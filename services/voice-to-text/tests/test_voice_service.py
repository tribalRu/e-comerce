"""Тесты HTTP-контракта сайдкара voice-to-text (без настоящей модели)."""

from __future__ import annotations

import threading
import time

import pytest
from fastapi.testclient import TestClient

from voice_service import ModelLoadError, VoiceConfig, create_app, load_whisper_model


class FakeSegment:
    def __init__(self, text: str) -> None:
        self.text = text


class FakeInfo:
    def __init__(self, language: str = "ru", duration: float = 1.5) -> None:
        self.language = language
        self.duration = duration


class FakeModel:
    def __init__(
        self,
        segments=(" Привет", " мир "),
        language: str = "ru",
        duration: float = 1.5,
        error: Exception | None = None,
        delay: float = 0.0,
    ) -> None:
        self.segments = segments
        self.language = language
        self.duration = duration
        self.error = error
        self.delay = delay
        self.calls: list[dict] = []
        self.payloads: list[bytes] = []

    def transcribe(self, audio, **kwargs):
        self.calls.append(kwargs)
        self.payloads.append(audio.getvalue() if hasattr(audio, "getvalue") else b"")
        if self.delay:
            time.sleep(self.delay)
        if self.error is not None:
            raise self.error

        def iterator():
            for segment in self.segments:
                yield FakeSegment(segment)

        return iterator(), FakeInfo(self.language, self.duration)


def make_config(**overrides) -> VoiceConfig:
    defaults = dict(
        model="test-model",
        initial_prompt="Кукла Барби",
        queue_timeout_seconds=1.0,
        max_audio_bytes=64,
    )
    defaults.update(overrides)
    return VoiceConfig(**defaults)


def make_client(model: FakeModel | None = None, config: VoiceConfig | None = None):
    fake = model if model is not None else FakeModel()
    cfg = config if config is not None else make_config()
    app = create_app(config=cfg, model_factory=lambda _cfg: fake)
    return TestClient(app), fake


def post_audio(client: TestClient, data: bytes = b"audio-bytes", **form):
    files = {"audio": ("voice.webm", data, "audio/webm")}
    return client.post("/transcribe", files=files, data=form or None)


def test_health_reports_ready_model():
    client, _ = make_client()
    with client:
        response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "model": "test-model", "ready": True}


def test_transcribe_joins_segments_and_returns_metadata():
    client, fake = make_client()
    with client:
        response = post_audio(client)
    assert response.status_code == 200
    body = response.json()
    assert body["text"] == "Привет мир"
    assert body["language"] == "ru"
    assert body["duration_ms"] == 1500
    assert body["elapsed_ms"] >= 0
    assert fake.payloads[0] == b"audio-bytes"
    assert fake.calls[0] == {
        "language": None,
        "beam_size": 1,
        "vad_filter": True,
        "initial_prompt": "Кукла Барби",
        "without_timestamps": True,
    }


def test_language_form_field_is_forwarded():
    client, fake = make_client()
    with client:
        response = post_audio(client, language="EN")
    assert response.status_code == 200
    assert fake.calls[0]["language"] == "en"


def test_config_language_is_used_by_default():
    client, fake = make_client(config=make_config(language="ru"))
    with client:
        post_audio(client)
    assert fake.calls[0]["language"] == "ru"


def test_empty_audio_is_rejected():
    client, _ = make_client()
    with client:
        response = post_audio(client, data=b"")
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "invalid_audio"


def test_too_large_audio_is_rejected():
    client, _ = make_client()
    with client:
        response = post_audio(client, data=b"x" * 65)
    assert response.status_code == 413
    assert response.json()["error"]["code"] == "audio_too_large"


def test_invalid_language_is_rejected():
    client, _ = make_client()
    with client:
        response = post_audio(client, language="russian!")
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "invalid_language"


def test_missing_audio_is_rejected():
    client, _ = make_client()
    with client:
        response = client.post("/transcribe", data={"language": "ru"})
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "invalid_request"


def test_busy_lock_returns_429():
    cfg = make_config(queue_timeout_seconds=0.01)
    app = create_app(config=cfg, model_factory=lambda _cfg: FakeModel())
    with TestClient(app) as client:
        assert app.state.transcribe_lock.acquire(blocking=False)
        try:
            response = post_audio(client)
        finally:
            app.state.transcribe_lock.release()
    assert response.status_code == 429
    assert response.json()["error"]["code"] == "busy"


def test_model_error_returns_invalid_audio():
    client, _ = make_client(model=FakeModel(error=ValueError("bad audio")))
    with client:
        response = post_audio(client)
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "invalid_audio"


def test_missing_local_model_raises_load_error(tmp_path):
    cfg = make_config(model="tiny", model_dir=str(tmp_path), local_files_only=True)
    with pytest.raises(ModelLoadError):
        load_whisper_model(cfg)


def test_requests_are_serialized_by_lock():
    client, fake = make_client(model=FakeModel(delay=0.05))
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
