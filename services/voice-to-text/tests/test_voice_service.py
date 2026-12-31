"""Тесты HTTP-контракта сайдкара voice-to-text (без Rust-воркера и моделей).

ASR-бэкенд подменяется фейком: проверяем валидацию входа, маппинг ошибок,
язык по умолчанию, декодирование WAV через PyAV и замок очереди.
"""

from __future__ import annotations

import io
import threading
import wave

import numpy as np
from fastapi.testclient import TestClient

from voice_service import (
    AsrUnavailableError,
    UnsupportedLanguageError,
    VoiceConfig,
    create_app,
    read_context_file,
    resolve_context_phrases,
)


class FakeAsr:
    def __init__(self, text: str = " Привет  мир ", language: str = "ru", error: Exception | None = None):
        self.text = text
        self.language = language
        self.error = error
        self.calls: list[tuple[int, str]] = []
        self.started = False
        self.stopped = False
        self.languages = ["en", "ru", "uk"]

    def start(self) -> None:
        self.started = True

    def stop(self) -> None:
        self.stopped = True

    def transcribe(self, pcm, language: str):
        self.calls.append((int(np.asarray(pcm).size), language))
        if self.error is not None:
            raise self.error
        return self.text, self.language, 12


def make_wav(seconds: float = 0.1, sample_rate: int = 16000) -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(sample_rate)
        wav.writeframes(b"\x00\x00" * int(sample_rate * seconds))
    return buffer.getvalue()


def make_config(**overrides) -> VoiceConfig:
    defaults = dict(
        models=("test.tzf",),
        language="ru",
        queue_timeout_seconds=1.0,
        max_audio_bytes=64 * 1024,
    )
    defaults.update(overrides)
    return VoiceConfig(**defaults)


def make_client(fake: FakeAsr | None = None, config: VoiceConfig | None = None):
    asr = fake if fake is not None else FakeAsr()
    cfg = config if config is not None else make_config()
    app = create_app(config=cfg, asr_factory=lambda _cfg: asr)
    return TestClient(app), asr


def post_audio(client: TestClient, data: bytes | None = None, **form):
    payload = make_wav() if data is None else data
    files = {"audio": ("voice.wav", payload, "audio/wav")}
    return client.post("/transcribe", files=files, data=form or None)


def test_health_reports_ready_model():
    client, _ = make_client()
    with client:
        response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["model"] == "tinyasr:test"
    assert body["ready"] is True
    assert body["languages"] == ["en", "ru", "uk"]


def test_transcribe_decodes_audio_and_returns_metadata():
    client, fake = make_client()
    with client:
        response = post_audio(client)
    assert response.status_code == 200
    body = response.json()
    assert body["text"] == "Привет мир"
    assert body["language"] == "ru"
    assert body["duration_ms"] == 100
    assert body["elapsed_ms"] >= 0
    assert fake.calls == [(1600, "ru")]


def test_language_form_field_is_forwarded():
    client, fake = make_client()
    with client:
        response = post_audio(client, language="EN")
    assert response.status_code == 200
    assert fake.calls[0][1] == "en"


def test_config_language_is_used_by_default():
    client, fake = make_client(config=make_config(language="uk"))
    with client:
        post_audio(client)
    assert fake.calls[0][1] == "uk"


def test_empty_audio_is_rejected():
    client, _ = make_client()
    with client:
        response = post_audio(client, data=b"")
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "invalid_audio"


def test_undecodable_audio_is_rejected():
    client, fake = make_client()
    with client:
        response = post_audio(client, data=b"not an audio file at all")
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "invalid_audio"
    assert fake.calls == []


def test_too_large_audio_is_rejected():
    client, _ = make_client(config=make_config(max_audio_bytes=1024))
    with client:
        response = post_audio(client, data=b"x" * 2048)
    assert response.status_code == 413
    assert response.json()["error"]["code"] == "audio_too_large"


def test_invalid_language_is_rejected():
    client, fake = make_client()
    with client:
        response = post_audio(client, language="russian!")
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "invalid_language"
    assert fake.calls == []


def test_missing_audio_is_rejected():
    client, _ = make_client()
    with client:
        response = client.post("/transcribe", data={"language": "ru"})
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "invalid_request"


def test_busy_lock_returns_429():
    cfg = make_config(queue_timeout_seconds=0.01)
    app = create_app(config=cfg, asr_factory=lambda _cfg: FakeAsr())
    with TestClient(app) as client:
        assert app.state.transcribe_lock.acquire(blocking=False)
        try:
            response = post_audio(client)
        finally:
            app.state.transcribe_lock.release()
    assert response.status_code == 429
    assert response.json()["error"]["code"] == "busy"


def test_unsupported_language_maps_to_400():
    client, _ = make_client(fake=FakeAsr(error=UnsupportedLanguageError("нет такого языка")))
    with client:
        response = post_audio(client)
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "invalid_language"
    assert "нет такого языка" in response.json()["error"]["message"]


def test_worker_failure_maps_to_503():
    client, _ = make_client(fake=FakeAsr(error=AsrUnavailableError("воркер упал")))
    with client:
        response = post_audio(client)
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "model_not_ready"


def test_empty_text_is_returned_as_is():
    client, _ = make_client(fake=FakeAsr(text="   "))
    with client:
        response = post_audio(client)
    assert response.status_code == 200
    assert response.json()["text"] == ""


def test_requests_are_serialized_by_lock():
    client, fake = make_client()
    with client:
        results: list[int] = []

        def call():
            results.append(post_audio(client).status_code)

        threads = [threading.Thread(target=call) for _ in range(2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
    assert results == [200, 200]
    assert len(fake.calls) == 2


def test_config_from_env_parses_lists(monkeypatch):
    monkeypatch.setenv("VOICE_MODELS", "models/en-ru-uk.tzf, models/pl-cs-sk.tzf")
    monkeypatch.setenv("VOICE_CONTEXT_PHRASES", "Барби; Монстер Хай ;")
    monkeypatch.setenv("VOICE_LANGUAGE", "RU")
    cfg = VoiceConfig.from_env()
    assert cfg.models == ("models/en-ru-uk.tzf", "models/pl-cs-sk.tzf")
    assert cfg.context_phrases == ("Барби", "Монстер Хай")
    assert cfg.language == "ru"


def test_config_from_env_reads_context_file(monkeypatch):
    monkeypatch.setenv("VOICE_CONTEXT_FILE", "custom-context.txt")
    assert VoiceConfig.from_env().context_file == "custom-context.txt"


def test_read_context_file_skips_comments_and_duplicates(tmp_path):
    path = tmp_path / "context.txt"
    path.write_text(
        "# комментарий\n\nКукла Барби\n  Monster High  \nкукла барби\nМонстер Хай\n",
        encoding="utf-8",
    )
    assert read_context_file(path) == ("Кукла Барби", "Monster High", "Монстер Хай")


def test_context_file_is_used_when_env_is_not_set(monkeypatch, tmp_path):
    monkeypatch.delenv("VOICE_CONTEXT_PHRASES", raising=False)
    path = tmp_path / "context.txt"
    path.write_text("Кукла Барби\nМонстер Хай\n", encoding="utf-8")
    cfg = make_config(context_file=str(path))
    assert resolve_context_phrases(cfg) == ("Кукла Барби", "Монстер Хай")


def test_missing_context_file_falls_back_to_builtin_list(monkeypatch, tmp_path):
    monkeypatch.delenv("VOICE_CONTEXT_PHRASES", raising=False)
    cfg = make_config(context_file=str(tmp_path / "nope.txt"))
    assert resolve_context_phrases(cfg) == cfg.context_phrases


def test_env_context_phrases_override_file(monkeypatch, tmp_path):
    path = tmp_path / "context.txt"
    path.write_text("Из файла\n", encoding="utf-8")
    monkeypatch.setenv("VOICE_CONTEXT_PHRASES", "Барби; Монстер Хай")
    cfg = VoiceConfig(context_phrases=("Барби", "Монстер Хай"), context_file=str(path))
    assert resolve_context_phrases(cfg) == ("Барби", "Монстер Хай")
