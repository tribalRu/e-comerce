# voice-to-text

Python-сайдкар сайта для голосового поиска: локальное распознавание речи
через `faster-whisper` (CPU, int8). Модель `small` мультиязычная — русский
основной, остальные языки работают без отдельных моделей (язык определяется
автоматически, `VOICE_LANGUAGE` фиксирует его принудительно).

Служит только `127.0.0.1:3004` (порт наружу не открывается): сайт вызывает его
из `POST /api/voice/transcribe` (`src/app/api/voice/transcribe/route.ts`).
Аудио не сохраняется на диск и не логируется — в лог пишутся размер, язык,
длительность и время обработки.

## Установка

### Windows (разработка)

Нужен Python 3.11+ (FastAPI 0.170 требует >= 3.11).

```powershell
cd services/voice-to-text
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe download_model.py --model small
```

Для тестов: `.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt`.

### Debian 13 (сервер)

```bash
apt install python3-venv
cd /opt/catalog/services/voice-to-text
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python download_model.py --model small
```

Модель (~0.5 ГБ) скачивается из HuggingFace один раз. Если с сервера
HuggingFace недоступен — скопируйте каталог `models/` с машины разработчика
(venv не копируется, он различается между Windows и Linux).

## Запуск

```bash
.venv/bin/python -m uvicorn voice_service:app --host 127.0.0.1 --port 3004 --workers 1 --no-access-log
```

или `.venv/bin/python voice_service.py` (берёт `VOICE_HOST`/`VOICE_PORT` из env).

При старте сервис загружает модель в память и прогревает её короткой тишиной
(2–4 с). С `VOICE_LOCAL_FILES_ONLY=1` (по умолчанию) в сеть за моделью не
ходит: если файлов нет — падает с `ModelLoadError`. Для разработки можно
поставить `VOICE_LOCAL_FILES_ONLY=0` — модель скачается при первом старте.

## Переменные окружения

| Переменная | По умолчанию | Значение |
|---|---|---|
| `VOICE_HOST` | `127.0.0.1` | адрес прослушивания (наружу не выставлять) |
| `VOICE_PORT` | `3004` | порт |
| `VOICE_MODEL` | `small` | имя модели faster-whisper или путь к каталогу; `base` — легче и хуже на русском, `medium` — 2.5–3.5 ГБ RAM |
| `VOICE_MODEL_DIR` | `models` | каталог загруженных моделей (относительно скрипта) |
| `VOICE_CPU_THREADS` | `2` | потоков CPU на распознавание |
| `VOICE_BEAM_SIZE` | `1` | жадный декодинг: быстрее и достаточно для коротких фраз |
| `VOICE_LANGUAGE` | пусто (авто) | код языка, например `ru`, — фиксирует язык |
| `VOICE_INITIAL_PROMPT` | список брендов каталога | доменный промпт: подсказывает бренды («Барби», «Монстер Хай»…) |
| `VOICE_MAX_AUDIO_BYTES` | `1048576` | предел размера аудио (1 МБ) |
| `VOICE_QUEUE_TIMEOUT_SECONDS` | `10` | сколько ждать очереди при занятом сервисе (дальше 429) |
| `VOICE_LOCAL_FILES_ONLY` | `1` | не скачивать модель из сети при старте |
| `VOICE_LOG_LEVEL` | `INFO` | уровень логирования |

## HTTP-контракт

`GET /health`

```json
{ "status": "ok", "model": "small", "ready": true }
```

`POST /transcribe` — `multipart/form-data`: `audio` (файл), `language` (опционально, `^[a-z]{2,3}$`)

```json
{ "text": "кукла барби", "language": "ru", "duration_ms": 3200, "elapsed_ms": 780 }
```

| Статус | `error.code` | Причина |
|---|---|---|
| 400 | `invalid_audio` | пустой файл, не декодируется |
| 400 | `invalid_language` | язык не `^[a-z]{2,3}$` |
| 400 | `invalid_request` | нет поля `audio` / не multipart |
| 413 | `audio_too_large` | больше `VOICE_MAX_AUDIO_BYTES` |
| 429 | `busy` | сервис занят дольше `VOICE_QUEUE_TIMEOUT_SECONDS` |
| 503 | `model_not_ready` | модель ещё не загружена |

Запросы сериализуются замком: один воркер, один запрос за раз.

## Тесты

```powershell
.\.venv\Scripts\python.exe -m pytest
```

```bash
.venv/bin/python -m pytest
```

Тесты не скачивают модель: `WhisperModel` подменяется фейком, проверяется
HTTP-контракт (флаги `language`/`beam_size`/`vad_filter`/`initial_prompt`,
лимиты, замок, ошибка загрузки модели).
