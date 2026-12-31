# voice-to-text

Python-сайдкар сайта для голосового поиска: локальное распознавание речи
через **tinyasr** (Rust, INT4 Zipformer) — модель `en-ru-uk` весит ~37 МБ,
занимает ~150 МБ RAM и распознаёт короткую фразу за доли секунды даже на
CPU без AVX2 (на нашем сервере: 6–20 с живой речи → 0.2–1.1 с).

Внутри два процесса:

- `voice_service.py` — FastAPI на `127.0.0.1:3004`: принимает multipart-аудио
  (webm/opus из браузера, wav, ogg…), декодирует через PyAV (ffmpeg внутри)
  в PCM 16 кГц mono, держит очередь (один запрос за раз) и отдаёт текст;
- `asr_worker` (Rust, `asr_worker/`) — постоянный процесс с моделью в памяти,
  общается с Python через stdin/stdout (протокол в `asr_worker/src/main.rs`).
  Упал — `voice_service.py` перезапустит его на следующем запросе.

Исходники tinyasr — в `vendor/tinyasr/` (Apache-2.0, github.com/dkaraush/tinyasr,
зафиксированная копия; внешних crates-зависимостей нет, сборка офлайн).
Аудио не сохраняется на диск и не логируется — в лог пишутся размер, язык,
длительность и время обработки.

## Установка

Нужен Python 3.11+ и Rust **≥ 1.89** (tinyasr использует AVX-512-интринсики;
в Debian 13 `apt install rustc` даёт 1.85 — не хватает, нужен rustup).

### Windows (разработка)

```powershell
cd services/voice-to-text
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe download_models.py
cd asr_worker
cargo build --release
```

Для тестов: `.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt`.

### Debian 13 (сервер)

```bash
cd /opt/catalog/services/voice-to-text
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python download_models.py          # models/en-ru-uk.tzf (~37 МБ) + silero_vad.onnx
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal
export PATH="$HOME/.cargo/bin:$PATH"
(cd asr_worker && cargo build --release)     # бинарник asr_worker/target/release/asr_worker
```

Модели скачиваются с закреплённой ревизии HuggingFace
`TelegramMessenger/TinyASR` (`download_models.py`). Если с сервера
HuggingFace недоступен — скопируйте каталог `models/` с машины разработчика.

## Запуск

```bash
.venv/bin/python -m uvicorn voice_service:app --host 127.0.0.1 --port 3004 --workers 1 --no-access-log
```

или `.venv/bin/python voice_service.py` (берёт `VOICE_HOST`/`VOICE_PORT` из env).
При старте сервис поднимает воркер, ждёт его готовности (~0.5–1 с загрузка
модели) и прогревает 0.5 с тишины — первый реальный запрос не медленнее
остальных.

## Языки

tinyasr распознаёт **строго один язык за раз**, выбранный заранее.
`VOICE_LANGUAGE` (по умолчанию `ru`) — язык запросов; модель `en-ru-uk`
поддерживает `ru`, `en`, `uk`. Неподдерживаемый язык → `400 invalid_language`
со списком доступных. Чтобы добавить языки — скачайте ещё модель tinyasr
(например `pl-cs-sk.tzf`) и перечислите её в `VOICE_MODELS` через запятую:
языки всех загруженных моделей объединяются (`VOICE_MODELS=models/en-ru-uk.tzf,models/pl-cs-sk.tzf`).

## Хотворды каталога

Подсказки декодеру (бренды, линейки, персонажи, категории) читаются из файла
`context-phrases.txt` рядом с сервисом (`VOICE_CONTEXT_FILE`, одна фраза на
строку, `#` — комментарии, до 150 фраз). Файл генерируется из БД сайта;
ручные и авто-добавленные слова (`bun run voice:misses --append`) лежат рядом в
`context-extra.txt` — генератор их не затирает, а подмешивает в список:

```bash
# из корня репозитория (на сервере — cd /opt/catalog)
bun run voice:context              # → services/voice-to-text/context-phrases.txt
bun run voice:context -- --dry-run # только показать список
```

После обновления перезапустите сервис (`systemctl restart catalog-voice`); на
сервере это делает `catalog-voice-reload.path` автоматически (см.
`docs/production-deploy.md` §6.1). Ручную правку `context-extra.txt` подхватывает
часовой таймер, а сразу — `bun run voice:context`. Промахи голосового поиска
(`results: 0`) можно посмотреть командой `bun run voice:misses` (читает
`journalctl -u catalog-site`), с `--append` — дописать подходящие в
`context-extra.txt`.
Приоритет: env `VOICE_CONTEXT_PHRASES` (через `;`) > файлы > встроенный список.

## Переменные окружения

| Переменная | По умолчанию | Значение |
|---|---|---|
| `VOICE_HOST` | `127.0.0.1` | адрес прослушивания (наружу не выставлять) |
| `VOICE_PORT` | `3004` | порт |
| `VOICE_MODELS` | `models/en-ru-uk.tzf` | файлы моделей `.tzf` через запятую |
| `VOICE_VAD` | `models/silero_vad.onnx` | Silero VAD |
| `VOICE_LANGUAGE` | `ru` | язык по умолчанию (должен быть у загруженной модели) |
| `VOICE_BEAM` | `4` | ширина бима (1 — жадный, быстрее; 4 — точнее) |
| `VOICE_CPU_THREADS` | `2` | потоков CPU на распознавание |
| `VOICE_CONTEXT_PHRASES` | встроенный список | хотворды через `;`; если задана — перекрывает файл словаря (пусто — выключить биасинг) |
| `VOICE_CONTEXT_FILE` | `context-phrases.txt` | файл хотвордов рядом с сервисом (генерирует `bun run voice:context`) |
| `VOICE_MAX_AUDIO_BYTES` | `1048576` | предел размера аудио (1 МБ) |
| `VOICE_QUEUE_TIMEOUT_SECONDS` | `10` | сколько ждать очереди при занятом сервисе (дальше 429) |
| `VOICE_WORKER_BIN` | `asr_worker/target/release/asr_worker` | путь к Rust-воркеру |
| `VOICE_LOG_LEVEL` | `INFO` | уровень логирования |

## HTTP-контракт

`GET /health`

```json
{ "status": "ok", "model": "tinyasr:en-ru-uk", "ready": true, "languages": ["en", "ru", "uk"] }
```

`POST /transcribe` — `multipart/form-data`: `audio` (файл), `language` (опционально, `^[a-z]{2,3}$`)

```json
{ "text": "кукла барби", "language": "ru", "duration_ms": 1200, "elapsed_ms": 180 }
```

| Статус | `error.code` | Причина |
|---|---|---|
| 400 | `invalid_audio` | пустой файл, не декодируется |
| 400 | `invalid_language` | язык не `^[a-z]{2,3}$` или не поддерживается моделью |
| 400 | `invalid_request` | нет поля `audio` / не multipart |
| 413 | `audio_too_large` | больше `VOICE_MAX_AUDIO_BYTES` или длиннее 60 с |
| 429 | `busy` | сервис занят дольше `VOICE_QUEUE_TIMEOUT_SECONDS` |
| 503 | `model_not_ready` | воркер ещё не готов / упал |

Запросы сериализуются замком: один воркер, один запрос за раз.

## Мини-бенч на своих фразах

`tools/voice_bench.py` прогоняет каталог аудио через работающий сервис и
считает WER по словам (если рядом с аудио лежит `.txt` с эталонным текстом) и
медианную латентность:

```bash
.venv/bin/python tools/voice_bench.py eval/            # wav/webm/ogg/mp4/m4a…
.venv/bin/python tools/voice_bench.py eval/ --lang en  # другой язык
```

Удобно для подбора `VOICE_BEAM` и проверки, помогает ли новый словарь
хотвордов: снимите 20–30 доменных фраз («кукла барби», «монстер хай 30 см»,
«дефа люси коллекционная»…), положите парами `*.wav`/`*.txt` и сравните WER
до/после.

## Тесты

Python (HTTP-контракт, ASR-бэкенд подменён фейком):

```powershell
.\.venv\Scripts\python.exe -m pytest
```

```bash
.venv/bin/python -m pytest
```

Rust-воркер проверяется сборкой (`cargo build --release`) и на живых
записях — пример вызова: `asr_worker --vad models/silero_vad.onnx --model models/en-ru-uk.tzf --threads 4 --beam 4`.
