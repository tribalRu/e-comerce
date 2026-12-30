"""Локальное распознавание речи для голосового поиска (faster-whisper, CPU int8).

Сайдкар сайта: слушает только 127.0.0.1, модель держит в памяти, запросы
сериализует (один воркер, один замок). Контракт:

  GET  /health      -> {"status": "ok", "model": "...", "ready": true}
  POST /transcribe  (multipart: audio=<файл>, language?=<код>)
      -> 200 {"text": "...", "language": "ru", "duration_ms": 1500, "elapsed_ms": 420}
      -> 400 {"error": {"code": "invalid_audio" | "invalid_language" | "invalid_request", ...}}
      -> 413 {"error": {"code": "audio_too_large", ...}}
      -> 429 {"error": {"code": "busy", ...}}
      -> 503 {"error": {"code": "model_not_ready", ...}}

Аудио не сохраняется на диск и не логируется: в лог пишутся только размер,
язык, длительность и время обработки. Язык по умолчанию определяется
автоматически (Whisper мультиязычный); VOICE_LANGUAGE фиксирует его принудительно.
"""

from __future__ import annotations

import io
import logging
import os
import re
import threading
import time
import wave
from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import BinaryIO, Callable, Optional

from fastapi import FastAPI, File, Form, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

logger = logging.getLogger("voice_service")

# Доменный промпт: подсказывает модели бренды и термины каталога — короткие
# поисковые фразы вроде «барби» иначе распознаются с опечатками.
DEFAULT_INITIAL_PROMPT = (
    "Кукла Барби, Монстер Хай, LOL Surprise, Bratz, кукла, кукольная одежда, "
    "аксессуары, набор, домик, коляска, кухня, коллекционная кукла."
)

LANGUAGE_PATTERN = re.compile(r"^[a-z]{2,3}$")


@dataclass(frozen=True)
class VoiceConfig:
    model: str = "small"
    model_dir: str = "models"
    cpu_threads: int = 2
    beam_size: int = 1
    language: str = ""
    initial_prompt: str = DEFAULT_INITIAL_PROMPT
    max_audio_bytes: int = 1_048_576
    queue_timeout_seconds: float = 10.0
    local_files_only: bool = True
    log_level: str = "INFO"
    host: str = "127.0.0.1"
    port: int = 3004

    @classmethod
    def from_env(cls) -> "VoiceConfig":
        return cls(
            model=_env_str("VOICE_MODEL", cls.model),
            model_dir=_env_str("VOICE_MODEL_DIR", cls.model_dir),
            cpu_threads=_env_int("VOICE_CPU_THREADS", cls.cpu_threads, minimum=1),
            beam_size=_env_int("VOICE_BEAM_SIZE", cls.beam_size, minimum=1),
            language=_env_str("VOICE_LANGUAGE", cls.language).lower(),
            initial_prompt=_env_str("VOICE_INITIAL_PROMPT", cls.initial_prompt),
            max_audio_bytes=_env_int("VOICE_MAX_AUDIO_BYTES", cls.max_audio_bytes, minimum=1024),
            queue_timeout_seconds=_env_float(
                "VOICE_QUEUE_TIMEOUT_SECONDS", cls.queue_timeout_seconds, minimum=0.0
            ),
            local_files_only=_env_bool("VOICE_LOCAL_FILES_ONLY", cls.local_files_only),
            log_level=_env_str("VOICE_LOG_LEVEL", cls.log_level).upper(),
            host=_env_str("VOICE_HOST", cls.host),
            port=_env_int("VOICE_PORT", cls.port, minimum=1),
        )

    def resolved_model_dir(self) -> Path:
        path = Path(self.model_dir).expanduser()
        if not path.is_absolute():
            path = Path(__file__).resolve().parent / path
        return path


def _env_str(name: str, default: str) -> str:
    raw = os.environ.get(name)
    return default if raw is None else raw.strip()


def _env_int(name: str, default: int, *, minimum: int) -> int:
    raw = os.environ.get(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        value = int(raw.strip())
    except ValueError:
        return default
    return value if value >= minimum else default


def _env_float(name: str, default: float, *, minimum: float) -> float:
    raw = os.environ.get(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        value = float(raw.strip())
    except ValueError:
        return default
    return value if value >= minimum else default


def _env_bool(name: str, default: bool) -> bool:
    raw = os.environ.get(name)
    if raw is None or raw.strip() == "":
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


class ModelLoadError(RuntimeError):
    """Модель не загрузилась: нет faster-whisper, нет файлов модели, битый каталог."""


def build_silence_wav(seconds: float = 0.3, sample_rate: int = 16000) -> bytes:
    """Короткая тишина в WAV — прогрев декодера и модели при старте сервиса."""
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(sample_rate)
        wav.writeframes(b"\x00\x00" * int(sample_rate * seconds))
    return buffer.getvalue()


def _transcribe_options(config: VoiceConfig, language: Optional[str]) -> dict:
    return {
        "language": language or None,
        "beam_size": config.beam_size,
        "vad_filter": True,
        "initial_prompt": config.initial_prompt or None,
        # Поиску не нужны таймкоды — меньше токенов декодера и чуть быстрее.
        "without_timestamps": True,
    }


def _consume_transcription(model, audio: BinaryIO, config: VoiceConfig, language: Optional[str]):
    segments, info = model.transcribe(audio, **_transcribe_options(config, language))
    text = " ".join("".join(segment.text for segment in segments).split())
    return text, info


def load_whisper_model(config: VoiceConfig):
    try:
        from faster_whisper import WhisperModel
    except Exception as exc:
        raise ModelLoadError("faster-whisper не установлен") from exc

    model_dir = config.resolved_model_dir()
    try:
        model_dir.mkdir(parents=True, exist_ok=True)
    except OSError as exc:
        raise ModelLoadError(f"Не удалось создать каталог модели {model_dir}: {exc}") from exc

    try:
        model = WhisperModel(
            config.model,
            device="cpu",
            compute_type="int8",
            cpu_threads=config.cpu_threads,
            download_root=str(model_dir),
            local_files_only=config.local_files_only,
        )
    except Exception as exc:
        raise ModelLoadError(f"Не удалось загрузить модель «{config.model}»: {exc}") from exc

    try:
        _consume_transcription(
            model, io.BytesIO(build_silence_wav()), config, config.language or None
        )
    except Exception:
        logger.warning("Прогрев модели не удался — первый запрос будет медленнее", exc_info=True)
    return model


def error_json(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse(
        status_code=status,
        content={"error": {"code": code, "message": message}},
    )


def create_app(
    config: Optional[VoiceConfig] = None,
    model_factory: Optional[Callable[[VoiceConfig], object]] = None,
) -> FastAPI:
    cfg = config or VoiceConfig.from_env()
    logging.basicConfig(
        level=getattr(logging, cfg.log_level, logging.INFO),
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.transcribe_lock = threading.Lock()
        loader = model_factory or load_whisper_model
        app.state.model = loader(cfg)
        logger.info(
            "Модель распознавания загружена: %s (cpu_threads=%d)", cfg.model, cfg.cpu_threads
        )
        yield
        app.state.model = None

    app = FastAPI(
        title="voice-to-text",
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        lifespan=lifespan,
    )
    app.state.config = cfg
    app.state.model = None
    app.state.transcribe_lock = threading.Lock()

    @app.exception_handler(RequestValidationError)
    async def validation_error_handler(_request: Request, exc: RequestValidationError):
        logger.info("Некорректный запрос: %s", exc.errors())
        return error_json(400, "invalid_request", "Ожидается multipart/form-data с полем audio")

    @app.get("/health")
    def health():
        if app.state.model is None:
            return JSONResponse(
                status_code=503,
                content={"status": "starting", "model": cfg.model, "ready": False},
            )
        return {"status": "ok", "model": cfg.model, "ready": True}

    @app.post("/transcribe")
    def transcribe(
        request: Request,
        audio: UploadFile = File(...),
        language: Optional[str] = Form(None),
    ):
        model = request.app.state.model
        if model is None:
            return error_json(503, "model_not_ready", "Модель распознавания ещё не загружена")

        data = audio.file.read(cfg.max_audio_bytes + 1)
        if not data:
            return error_json(400, "invalid_audio", "Пустой аудиофайл")
        if len(data) > cfg.max_audio_bytes:
            return error_json(413, "audio_too_large", "Аудио слишком большое")

        requested = (language or "").strip().lower()
        if requested and not LANGUAGE_PATTERN.match(requested):
            return error_json(400, "invalid_language", "Некорректный код языка")
        resolved_language = requested or cfg.language or None

        lock: threading.Lock = request.app.state.transcribe_lock
        if not lock.acquire(timeout=cfg.queue_timeout_seconds):
            return error_json(429, "busy", "Сервис распознавания занят")

        try:
            started = time.perf_counter()
            try:
                text, info = _consume_transcription(model, io.BytesIO(data), cfg, resolved_language)
            except Exception:
                logger.exception("Ошибка распознавания (bytes=%d)", len(data))
                return error_json(400, "invalid_audio", "Не удалось распознать аудио")
            elapsed_ms = int(round((time.perf_counter() - started) * 1000))
        finally:
            lock.release()

        detected = getattr(info, "language", None) or resolved_language
        duration = getattr(info, "duration", None) or 0.0
        audio_ms = int(round(duration * 1000))
        logger.info(
            "transcribe: bytes=%d language=%s audio_ms=%d elapsed_ms=%d chars=%d",
            len(data),
            detected,
            audio_ms,
            elapsed_ms,
            len(text),
        )
        return {
            "text": text,
            "language": detected,
            "duration_ms": audio_ms,
            "elapsed_ms": elapsed_ms,
        }

    return app


app = create_app()


if __name__ == "__main__":
    import uvicorn

    cfg = VoiceConfig.from_env()
    uvicorn.run(
        app,
        host=cfg.host,
        port=cfg.port,
        log_level=cfg.log_level.lower(),
        access_log=False,
    )
