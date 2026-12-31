# Развёртывание на production (Debian)

Инструкция для текущего состояния репозитория: сайт + модуль импорта + воркер
+ сборка карточки товара из нескольких источников (`ProductSource`).

Порядок: подготовка → переменные окружения → миграции → сборка → сервисы →
nginx → проверка → откат.

---

## 0. Что нового и что из-за этого обязательно на сервере

| Изменение | Что требуется на сервере |
|---|---|
| Таблица `ProductSource` (варианты имени/описания/фото по ссылкам) | `prisma migrate deploy` для БД сайта — **обязательно** |
| `POST /api/sources/collect` в importer'е (сбор одного источника, HMAC) | importer должен быть запущен; `INTERNAL_API_SECRET` одинаковый у сайта и importer'а |
| Сайт ходит в importer по `IMPORTER_URL` (по умолчанию `http://127.0.0.1:3001`) | importer слушает только `127.0.0.1`; наружу порт 3001 не открывать |
| Фото грузит importer, галерею ведёт сайт | `PUBLIC_STORAGE_URL` сайта **обязан** совпадать с префиксом importer'а: `<S3_PUBLIC_URL>/<S3_BUCKET>` |
| Фото в `public/images`, добавленные **после** старта сервера (импорт, загрузка в CMS) | `PUBLIC_DIR` сайта = `/var/lib/catalog/public`, `LOCAL_UPLOAD_DIR` importer'а = `/var/lib/catalog/public/images/uploads` — один каталог на оба сервиса |
| Перевод EN→RU (мягкая стадия) | `TRANSLATE_*` — опционально: без провайдера стадия пропускается, импорт работает |
| YouLoveIt (Python-сайдкар) | venv на сервере: `services/youloveit-scraper/.venv` |
| Голосовой поиск (сайдкар `voice-to-text`, tinyasr + Rust-воркер) | venv + модели tinyasr (~37 МБ) в `services/voice-to-text`, Rust ≥ 1.89 (rustup) и `cargo build --release` в `asr_worker/`, новый юнит `catalog-voice` (§6.1), `VOICE_SERVICE_URL` в `site.env` (опционально), пересборка сайта (в `Permissions-Policy` открыт микрофон `microphone=(self)`) |
| Telegram-поля у `User` и бот `catalog-telegram-bot` | `prisma migrate deploy` для БД сайта; `TELEGRAM_*` в `/etc/catalog/site.env`; новый systemd-юнит (§6.1) |
| Чат поддержки сайта и Telegram-зеркало (`SupportConversation`, `SupportMessage`, `SiteSettings.supportChatEnabled`/`supportSchedule`) | `prisma migrate deploy` для БД сайта при остановленных сайте и боте; `TELEGRAM_SUPPORT_CHAT_ID` в `site.env`; `PUBLIC_SITE_URL` (https) — для кнопки «Открыть в поддержке»; чат по умолчанию выключен, включить во вкладке «Поддержка» (§6.1, §8) |
| Сервис заказов `orders` (своя БД, админка на 3002) | новый юнит `catalog-orders` (§6.1), `/etc/catalog/orders.env` (§3.3), перенос заказов `scripts/move-orders.ts` (§4.1), `ORDERS_URL` в `site.env` |

Миграции обратно не откатываются: `ProductSource` — новая таблица, её
наличие не мешает старому коду (см. §9).

---

## 1. Требования к серверу

- Debian 13 (или аналогичный Linux с glibc), пользователь сервиса без root.
- **Bun** (сборка и запуск), **Node.js 22+** (движок Next.js standalone).
- **Redis ≥ 7** (`redis-server` из репозитория Debian) — BullMQ требует
  блокирующих команд, эмуляторы не подходят.
- **nginx на сервере не нужен**: обратный прокси — OPNsense (в той же LAN),
  он же снимает TLS (Let's Encrypt) и закрывает origin от внешнего мира.
- **python3-venv** — для сайдкаров YouLoveIt и voice-to-text; **Rust ≥ 1.89**
  (rustup; в Debian 13 `apt install rustc` даёт 1.85 — не хватает) — сборка
  Rust-воркера распознавания речи.
- Файрвол: наружу у сервера открыт только SSH из LAN. Порт **3000** (сайт)
  слушает все интерфейсы (`HOSTNAME=0.0.0.0`): из LAN доступен по IP сервера
  (`192.168.1.119`, через него проксирует OPNsense), внутренние вызовы
  importer'а и воркера идут на `127.0.0.1` — при переезде на другой сервер
  меняется только IP в юните-прокси и белых списках, связи сервисов не зависят
  от IP. Порты **3001** (importer) и **6379** (Redis) — только `127.0.0.1`.

Проверка Redis (должен быть `PONG`):

```bash
redis-cli -a "$REDIS_PASSWORD" ping
```

Требования к `/etc/redis/redis.conf`:

```text
bind 127.0.0.1 -::1
requirepass <сильный пароль>
appendonly yes
maxmemory-policy noeviction
supervised systemd
```

`maxmemory-policy noeviction` обязателен: при вытеснении ключей BullMQ теряет
задачи.

---

## 2. Обновление кода

Все команды на сервере выполняются от сервисного пользователя `catalog`:
он владеет каталогом установки и `/etc/catalog/*.env` (root и личный пользователь
не подходят).

```bash
sudo -u catalog -H bash -lc '
  cd /opt/catalog            # каталог установки (свой путь)
  git fetch origin
  git checkout main
  git pull --ff-only origin main
'
```

Первый раз (клона):

```bash
git clone https://github.com/tribalRu/e-comerce.git /opt/catalog
```

Зависимости (workspaces, обязательно hoisted — иначе Turbopack не найдёт
`next/package.json`):

```bash
sudo -u catalog -H bash -lc '
  cd /opt/catalog
  bun install --linker=hoisted
  bun run db:generate                                # Prisma-клиент сайта
  cd mini-services/importer && bun run db:generate   # Prisma-клиент importer'а
'
```

`bun install --production` **не подходит**: воркер запускается через `tsx`
(devDependency) и без него не стартует.

### 2.1 Обновление уже установленной версии

Сборка выполняется только на сервере. Пересобирайте то, что изменилось
(для текущей версии: сайт и сервис заказов), затем перезапускайте юниты:

```bash
# 1) Код
sudo -u catalog -H bash -lc 'cd /opt/catalog && git fetch origin && git checkout main && git pull --ff-only origin main'

# 2) Зависимости (если менялись package.json/lockfile)
sudo -u catalog -H bash -lc 'cd /opt/catalog && bun install --linker=hoisted'

# 3) Клиенты Prisma (если менялись схемы: сейчас - схема сайта support_chat, схема orders)
sudo -u catalog -H bash -lc 'cd /opt/catalog && bun run db:generate'
sudo -u catalog -H bash -lc 'cd /opt/catalog/mini-services/orders && bun run db:generate'

# 4) Миграции (новые папки в prisma/migrations); env-файл обязателен:
# DATABASE_URL и секреты живут только в /etc/catalog/*.env.
# Миграция support_chat: остановите catalog-site и catalog-telegram-bot,
# примените migrate deploy, затем поднимите оба юнита снова.
sudo systemctl stop catalog-site catalog-telegram-bot
sudo -u catalog -H bash -lc 'cd /opt/catalog && set -a && . /etc/catalog/site.env && set +a && bunx prisma migrate deploy'
sudo -u catalog -H bash -lc 'cd /opt/catalog/mini-services/orders && set -a && . /etc/catalog/orders.env && set +a && bunx prisma migrate deploy'
sudo systemctl start catalog-site catalog-telegram-bot

# 5) Сборка сайта
sudo -u catalog -H bash -lc 'cd /opt/catalog && bun run build'

# 6) Сборка сервиса заказов (next start требует .next)
sudo -u catalog -H bash -lc 'cd /opt/catalog/mini-services/orders && set -a && . /etc/catalog/orders.env && set +a && bun run build'

# 7) Перезапуск
sudo systemctl restart catalog-site catalog-orders
```

Проверка: `systemctl is-active catalog-site catalog-orders`,
`curl -I http://192.168.1.119:3000/` → 200.

Новые переменные писем (необязательные) в `/etc/catalog/site.env`:
`PUBLIC_SITE_URL` (публичный адрес для ссылок и картинок в письмах) и
`EMAIL_REPLY_TO` (адрес ответов покупателей).

---

## 3. Переменные окружения

Файлы — вне репозитория, права `600`, владелец — пользователь сервиса:

```bash
install -d -m 750 -o catalog -g catalog /etc/catalog
install -m 600 -o catalog -g catalog /dev/null /etc/catalog/site.env
install -m 600 -o catalog -g catalog /dev/null /etc/catalog/importer.env
```

### 3.1 Сайт — `/etc/catalog/site.env`

| Переменная | Обязательна | Значение / комментарий |
|---|---|---|
| `NODE_ENV` | да | `production` |
| `DATABASE_URL` | да | `file:/var/lib/catalog/catalog.db` — **абсолютный** путь (Prisma считает относительные от каталога `prisma/`) |
| `ADMIN_PASSWORD` | да | пароль входа в админку |
| `ADMIN_SESSION_SECRET` | да | ≥ 32 символов, подпись cookie `km_admin` |
| `ADMIN_EXTERNAL_ACCESS` | нет | `block` (по умолчанию) — админка только из LAN и для адресов из `ADMIN_TRUSTED_IPS`; `allow` — админка доступна снаружи (пароль, CSRF и лимит входа продолжают работать). Подробнее: `docs/security.md` §3.1 |
| `ADMIN_TRUSTED_IPS` | нет | Белый список IP или IPv4-CIDR через запятую (`192.168.1.15,203.0.113.0/24`) — эти адреса получают админку независимо от режима. По умолчанию пусто |
| `PUBLIC_HOSTNAMES` | нет | `zetashop.top,www.zetashop.top` — имена хоста публичной витрины; запрос к такому имени считается внешним |
| `INTERNAL_API_SECRET` | да | ≥ 32 символов, **совпадает** с секретом importer'а (HMAC-SHA256) |
| `IMPORTER_URL` | да | `http://127.0.0.1:3001` |
| `IMPORTER_LONG_TIMEOUT_MS` | нет | `180000` — таймаут долгих операций (перевод, фото). Держите **выше** `TRANSLATE_TOTAL_TIMEOUT_MS` importer'а |
| `PUBLIC_STORAGE_URL` | да (для S3) | `<S3_PUBLIC_URL>/<S3_BUCKET>` — **ровно** тот префикс, который собирает importer, без завершающего `/`. Без неё сайт отвергает абсолютные URL фото как «чужой файл» |
| `PUBLIC_DIR` | да (prod) | `/var/lib/catalog/public` — каталог публичных файлов сайта (фото товаров, постеры баннера). Next 16 перечисляет `public/` один раз при старте, поэтому файлы, добавленные позже, отдаёт route handler `GET /images/<path>`, читающий этот каталог. Без переменной сайт берёт `public/` рядом с приложением (dev) |
| `TELEGRAM_BOT_TOKEN` | для уведомлений | токен бота от @BotFather. Без него уведомления, привязка в ЛК и зеркало поддержки молчат (заказы и чат на сайте работают) |
| `TELEGRAM_BOT_USERNAME` | для привязки | username бота без `@` — из него собирается ссылка `t.me/<bot>` в личном кабинете |
| `TELEGRAM_ADMIN_CHAT_ID` | нет | чат администратора для уведомлений о новых заказах; свой id бот пришлёт в ответ на `/start` |
| `TELEGRAM_SUPPORT_CHAT_ID` | нет | id закрытой группы-форума для зеркала чата поддержки. Бот — администратор группы с правом управления темами; пусто — зеркало выключено, переписка остаётся в админке |
| `PUBLIC_SITE_URL` | нет | публичный адрес сайта (https), например `https://zetashop.top`: ссылки и картинки в письмах, а также кнопка «Открыть в поддержке» в Telegram (для localhost/невалидного адреса кнопка не добавляется) |
| `YANDEX_SUGGEST_API_KEY` | нет | ключ «Геосаджеста» Яндекс Карт — подсказки города/улицы в форме адреса ЛК. Не задан — поля работают как обычный ввод |
| `VOICE_SERVICE_URL` | нет | `http://127.0.0.1:3004` — сайдкар распознавания речи (`services/voice-to-text`). Не задан — берётся этот же адрес |
| `VOICE_TIMEOUT_MS` | нет | `15000` — таймаут запроса к сайдкару распознавания (максимум 60000) |
| `NEXT_PUBLIC_ORDERS_ADMIN_URL` | нет | базовый адрес админки orders для ссылок «Управление заказами» и «Сроки доставки» (по умолчанию `http(s)://<хост сайта>:3002`, тот же `km_admin`) |
| `NEXT_PUBLIC_PURCHASING_ADMIN_URL` | нет | базовый адрес админки purchasing для ссылки «Управление закупками» (по умолчанию `http(s)://<хост сайта>:3003`, тот же `km_admin`) |

### 3.2 Importer — `/etc/catalog/importer.env`

| Переменная | Обязательна | Значение / комментарий |
|---|---|---|
| `NODE_ENV` | да | `production` |
| `IMPORTER_DATABASE_URL` | да | `file:/var/lib/catalog/importer.db?connection_limit=1&socket_timeout=5` |
| `INTERNAL_API_SECRET` | да | тот же, что у сайта |
| `SITE_INTERNAL_URL` | да | `http://127.0.0.1:3000` |
| `REDIS_URL` | да | `redis://:<пароль>@127.0.0.1:6379` — явный `127.0.0.1`, не `localhost` (иначе уход в IPv6) |
| `REDIS_QUEUE_PREFIX` | нет | `catalog` |
| `WORKER_QUEUE_NAME` / `WORKER_CONCURRENCY` | нет | `scrape` / `1` |
| `STORAGE_DRIVER` | да | `s3` (prod) или `local` |
| `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_BUCKET`, `S3_PUBLIC_URL` | да при `s3` | MinIO через `S3_ENDPOINT` + `S3_FORCE_PATH_STYLE=true`; бакет создаётся вручную, importer только проверяет `HeadBucket` |
| `LOCAL_UPLOAD_DIR` | нет | путь **от корня монорепо**; в prod при `local` — каталог, который реально отдаёт сайт (см. §6.2) |
| `CRAWLBASE_TOKEN` | для Amazon/Walmart/Target | без него эти источники завершаются «провайдер не настроен», остальные работают |
| `FIRECRAWL_API_KEY` | для Mattel | то же |
| `YOULOVEIT_PYTHON` | для YouLoveIt | абсолютный путь к интерпретатору venv; пусто — ищется `services/youloveit-scraper/.venv/bin/python` |
| `SCRAPER_MODE` | нет | `real` (по умолчанию при `NODE_ENV=production`); `stub` полностью отключает скрапинг и перевод |
| `IMAGE_ALLOW_PRIVATE_HOSTS` | нет | только `false` — при `production` значение `true` отвергается валидацией |
| `TRANSLATE_PROVIDER_CHAIN` | нет | `zai,openai-compat` или `openai-compat,openai-compat-local` |
| `TRANSLATE_BASE_URL`, `TRANSLATE_API_KEY`, `TRANSLATE_MODEL` | для `openai-compat` | пусто → провайдер считается ненастроенным, цепочка идёт дальше |
| `TRANSLATE_LOCAL_BASE_URL`, `TRANSLATE_LOCAL_MODEL` | для локального переводчика | Ollama / LM Studio |
| `TRANSLATE_NVIDIA_API_KEY`, `TRANSLATE_NVIDIA_MODEL` | для запасного провайдера NVIDIA NIM (имя в цепочке `openai-compat-nvidia`) | ключ с build.nvidia.com (`nvapi-…`); без ключа звено пропускается. Хост по умолчанию `https://integrate.api.nvidia.com/v1` (переопределяется `TRANSLATE_NVIDIA_BASE_URL`) |
| `TRANSLATE_TIMEOUT_MS`, `TRANSLATE_TOTAL_TIMEOUT_MS`, `TRANSLATE_LOCAL_TIMEOUT_MS` | нет | `120000` / `150000` / `300000`. `TRANSLATE_TOTAL_TIMEOUT_MS` держите **ниже** `IMPORTER_LONG_TIMEOUT_MS` сайта |
| `IMAGE_AUTO_MATCH_THRESHOLD`, `IMAGE_MAX_CANDIDATES_PER_ITEM` | нет | `0.55` / `24` — авто-подбор кандидатов фото (этап 9) |
| `IMAGE_MAX_PER_ITEM` | нет | `8` (максимум 50) — сколько фото товара скачивается за одну обработку; остальные добираются refresh'ом |
| `IMAGE_FILE_TIMEOUT_MS` | нет | `30000` — таймаут скачивания одного файла |
| `IMPORT_MAX_PER_HOUR`, `REFRESH_COOLDOWN_SECONDS` | нет | `20` / `300` |
| `IMPORT_RETENTION_COUNT` | нет | `200` — сколько завершённых импортов хранить; лишние удаляются после каждого импорта и по кнопке «Очистить историю» (каскадом элементы и кандидаты фото) |
| `IMPORT_LOG_RETENTION_DAYS` | нет | `30` — сырые ответы скраперов (logs/*) старше N дней удаляются; `0` — отключить |
| `LOG_LEVEL` | нет | `info` |

Полный шаблон с комментариями: `mini-services/importer/.env.example`.

### 3.3 Сервис заказов — `/etc/catalog/orders.env`

```bash
install -m 600 -o catalog -g catalog /dev/null /etc/catalog/orders.env
```

| Переменная | Обязательна | Значение / комментарий |
|---|---|---|
| `NODE_ENV` | да | `production` |
| `ORDERS_DATABASE_URL` | да | `file:/var/lib/catalog/orders.db` — абсолютный путь |
| `INTERNAL_API_SECRET` | да | тот же, что у сайта (HMAC) |
| `SITE_INTERNAL_URL` | да | `http://127.0.0.1:3000` — сюда orders шлёт уведомления о статусах |
| `ADMIN_PASSWORD` | да | тот же пароль админки |
| `ADMIN_SESSION_SECRET` | да | тот же секрет cookie `km_admin` |

### 3.4 Python-сайдкар YouLoveIt

```bash
cd /opt/catalog/services/youloveit-scraper
apt install -y python3-venv
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

venv создаётся на сервере: бинарники и shebang отличаются от Windows. Если
используется нестандартный путь — задайте `YOULOVEIT_PYTHON` в
`/etc/catalog/importer.env`.

### 3.5 Python-сайдкар голосового поиска (voice-to-text)

Локальное распознавание речи (tinyasr — Rust, INT4 Zipformer) для кнопки
микрофона в строке поиска. FastAPI на `127.0.0.1:3004` (наружу не
открывается): декодирует аудио через PyAV (ffmpeg внутри) и передаёт PCM
16 кГц в постоянный Rust-воркер `asr_worker` (модель в памяти). Исходники
tinyasr вендорены в `services/voice-to-text/vendor/tinyasr` (Apache-2.0,
внешних crates-зависимостей нет — сборка офлайн).

```bash
cd /opt/catalog/services/voice-to-text
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python download_models.py                 # en-ru-uk.tzf (~37 МБ) + silero_vad.onnx (~2 МБ)
# Rust ≥ 1.89: в Debian 13 apt даёт 1.85 (нет AVX-512-интринсиков tinyasr)
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal
export PATH="$HOME/.cargo/bin:$PATH"
(cd asr_worker && cargo build --release)            # asr_worker/target/release/asr_worker
```

Если с сервера HuggingFace недоступен — скопируйте каталог `models/` с
машины разработчика (venv и `target/` не копируются). Модель `en-ru-uk`:
~37 МБ на диске, ~130 МБ RAM, на этом сервере (Xeon E5-2640 v2, без AVX2)
6–20 с живой речи распознаются за 0.2–1.1 с при 4 потоках и `beam=4` —
в 10–20 раз быстрее faster-whisper. tinyasr распознаёт строго один язык за
раз: `VOICE_LANGUAGE` (ru), модель понимает ещё en и uk; чтобы добавить
языки, скачайте ещё модель (`download_models.py --models en-ru-uk,pl-cs-sk`)
и перечислите файлы в `VOICE_MODELS` через запятую.

Хотворды (подсказки декодеру: бренды, линейки, персонажи, категории) читаются из
файла `context-phrases.txt` рядом с сервисом (`VOICE_CONTEXT_FILE`, одна фраза на
строку; ручные/авто-добавленные слова — в `context-extra.txt` рядом). Файл
генерируется из БД сайта командой `bun run voice:context` идемпотентно (если
список не изменился, файл не перезаписывается). Всё обновление автоматизировано
(юниты — §6.1):

- `catalog-voice-context.timer` — раз в час пересобирает словарь из каталога
  (изменения брендов/линеек подхватываются сами);
- `catalog-voice-reload.path` — перезапускает `catalog-voice` при изменении
  итогового `context-phrases.txt`;
- `catalog-voice-misses.timer` — раз в неделю разбирает журнал сайта
  (`[voice-search] {"query":"…","results":N}`), пишет отчёт в
  `/var/lib/catalog/voice-misses.txt`, дописывает подходящие промахи
  (`results: 0`, 3–60 символов, до 6 слов, не больше 20 за запуск) в
  `context-extra.txt` и сразу пересобирает словарь (`voice:context`) →
  path unit перезапускает сайдкар.

Ручная правка `context-extra.txt` подхватывается часовым таймером, а сразу —
командой `bun run voice:context` (или `systemctl start catalog-voice-context.service`).
Вручную: `bun run voice:misses` (отчёт в stdout), `bun run voice:misses --append`
(пополнить словарь), `bun run voice:context` (пересобрать словарь). Env
`VOICE_CONTEXT_PHRASES` (через `;`) перекрывает файлы, если задан. При старте
воркер прогревается 0.5 с тишины — первый запрос после рестарта не медленнее
остальных.

`/etc/catalog/voice.env` (права `600`, владелец `catalog`):

```bash
install -m 600 -o catalog -g catalog /dev/null /etc/catalog/voice.env
```

| Переменная | Обязательна | Значение / комментарий |
|---|---|---|
| `VOICE_MODELS` | нет | `models/en-ru-uk.tzf` — файлы моделей через запятую |
| `VOICE_VAD` | нет | `models/silero_vad.onnx` — Silero VAD |
| `VOICE_CPU_THREADS` | нет | `4` — потоков CPU на распознавание |
| `VOICE_PORT` | нет | `3004` — сайдкар слушает только `127.0.0.1` |
| `VOICE_LANGUAGE` | нет | `ru` — язык по умолчанию (en/ru/uk у модели en-ru-uk) |
| `VOICE_BEAM` | нет | `4` — ширина бима (1 — жадный, быстрее; 4 — точнее) |
| `VOICE_CONTEXT_PHRASES` | нет | хотворды через `;`; если задана — перекрывает файл словаря |
| `VOICE_CONTEXT_FILE` | нет | `context-phrases.txt` — файл хотвордов рядом с сервисом (см. `bun run voice:context`) |
| `VOICE_MAX_AUDIO_BYTES` | нет | `1048576` — предел размера аудио (1 МБ) |
| `VOICE_QUEUE_TIMEOUT_SECONDS` | нет | `10` — ожидание очереди при занятом сервисе |

---

## 4. Миграции БД

Сайт (каталог, `Product`, `ProductImage`, `ProductSource`):

```bash
cd /opt/catalog
bunx prisma migrate deploy
```

Importer (своя БД `Import`/`ImportItem`/`ImageCandidate`/`Translation`):

```bash
cd /opt/catalog/mini-services/importer
bunx prisma migrate deploy
```

Проверка: в `_prisma_migrations` появилась запись
`20261129162040_add_product_source` (для текущей версии — `20261207090212_shipper_and_originals`,
`collection_ribbons` и `category_image_home`: шиппер/оригиналы учёта, ленты коллекций,
картинка и показ на главной у категорий, а также `20261226120728_support_chat`:
таблицы чата поддержки и настройки доступности в `SiteSettings`).

Миграцию `support_chat` применяйте при остановленных `catalog-site` и
`catalog-telegram-bot` (оба читают ту же SQLite-базу):

Порядок при деплое этой версии: сначала сайт (миграция + клиент + сборка), затем
importer. Старый importer без новых полей совместим с сайтом; новый importer против
старой strict-схемы drafts получил бы 400. Миграцию применять при остановленном сайте
(SQLite: `database is locked`), `DATABASE_URL` берётся из `/etc/catalog/site.env`. Каталоги БД должны быть доступны на
запись пользователю сервиса; SQLite работает в режиме WAL — файлы `*.db-wal`
и `*.db-shm` лежат рядом с базой, резервируйте место.

### 4.1 Перенос заказов в orders (один раз, сайт остановлен)

```bash
sudo systemctl stop catalog-site
cd /opt/catalog
sudo -u catalog -H bash -lc 'set -a && . /etc/catalog/site.env && . /etc/catalog/orders.env && set +a && bunx prisma migrate deploy --schema=mini-services/orders/prisma/schema.prisma && bun scripts/move-orders.ts'
sudo systemctl start catalog-orders catalog-site
```

`move-orders` печатает состояние целевой БД до/после и безопасен при повторе:
заказы вставляются по id, счётчик номера только растёт. После проверки (заказы в
админке orders и в ЛК совпадают) модели `Order`/`OrderItem` можно удалить из
схемы сайта отдельной миграцией.

---

## 5. Сборка

Сборка выполняется **на самом Debian-сервере**: только там есть нативный
движок Prisma `debian-openssl-3.0.x`, который должен попасть в
`.next/standalone`. Перенос `.next` с Windows не поддерживается.
Все команды — от пользователя `catalog` (см. §2), иначе не прочитаются
`/etc/catalog/*.env` с правами `600`.

```bash
cd /opt/catalog
bun run build                                   # next build + prepare-standalone

# Сборка importer'а требует env: модуль mini-services/importer/src/lib/env.ts
# проверяет переменные при импорте, а next build поднимает маршруты
# ("Collecting page data") — без env сборка падает с «Некорректное окружение
# importer».
#
# Env-файл читаем построчно, а не через source: "&" в значении (например,
# query-параметры в IMPORTER_DATABASE_URL) bash считает фоновым запуском, и
# переменная теряется. Формат файла — как у systemd EnvironmentFile.
cd mini-services/importer
while IFS= read -r line || [ -n "$line" ]; do
  case "$line" in
    ''|\#*) continue ;;
    *=*) ;;
    *) continue ;;
  esac
  key="${line%%=*}"; value="${line#*=}"
  value="${value%\"}"; value="${value#\"}"
  export "$key=$value"
done < /etc/catalog/importer.env
bun run build
```

Проверка нативного движка:

```bash
find /opt/catalog/.next/standalone -name 'libquery_engine-debian-openssl-3.0.x.so.node'
```

Файл должен существовать — иначе standalone-сервер падает на первом запросе
к БД.

---

## 6. Сервисы (systemd)

Единый пользователь `catalog`, рабочий каталог — каталог установки.

### 6.1 Юниты

`/etc/systemd/system/catalog-site.service`:

```ini
[Unit]
Description=KuklaMarket site
After=network.target

[Service]
Type=simple
User=catalog
WorkingDirectory=/opt/catalog
EnvironmentFile=/etc/catalog/site.env
Environment=NODE_ENV=production
Environment=PORT=3000
# 0.0.0.0 — все интерфейсы: LAN/OPNsense по IP сервера + 127.0.0.1
# для внутренних вызовов importer'а (не зависят от IP машины).
Environment=HOSTNAME=0.0.0.0
ExecStart=/usr/local/bin/bun run start
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

`/etc/systemd/system/catalog-importer.service`:

```ini
[Unit]
Description=KuklaMarket importer
After=network.target redis-server.service

[Service]
Type=simple
User=catalog
WorkingDirectory=/opt/catalog/mini-services/importer
EnvironmentFile=/etc/catalog/importer.env
Environment=NODE_ENV=production
ExecStart=/usr/local/bin/bun run start
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

`/etc/systemd/system/catalog-worker.service`:

```ini
[Unit]
Description=KuklaMarket importer worker
After=network.target redis-server.service

[Service]
Type=simple
User=catalog
WorkingDirectory=/opt/catalog/mini-services/importer
EnvironmentFile=/etc/catalog/importer.env
Environment=NODE_ENV=production
ExecStart=/usr/local/bin/bun run worker:prod
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

Запуск:

```bash
systemctl daemon-reload
systemctl enable --now catalog-site catalog-importer catalog-worker
systemctl status catalog-site catalog-importer catalog-worker
```

`/etc/systemd/system/catalog-telegram-bot.service` — бот уведомлений и привязки Telegram:

```ini
[Unit]
Description=KuklaMarket Telegram bot
After=network.target

[Service]
Type=simple
User=catalog
WorkingDirectory=/opt/catalog
EnvironmentFile=/etc/catalog/site.env
Environment=NODE_ENV=production
ExecStart=/usr/local/bin/bun run telegram:bot
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

```bash
systemctl daemon-reload
systemctl enable --now catalog-telegram-bot
```

Тот же `TELEGRAM_BOT_TOKEN` нельзя запускать одновременно в dev и prod: Telegram отдаёт обновления только одному получателю. Для разработки создайте отдельного бота. Второй экземпляр бота с тем же токеном для поддержки запускать нельзя — отдельный systemd-юнит не нужен, используется существующий `catalog-telegram-bot.service`.

### 6.1.1 Чат поддержки и Telegram-зеркало

- Виджет чата на витрине и раздел «Поддержка» в админке работают без Telegram: сообщения хранятся в БД сайта.
- Для зеркала создайте закрытую группу-форум, добавьте бота и назначьте его **администратором с правом управления темами** (`can_manage_topics`), иначе бот не получает сообщения обычных участников и не может создавать темы. Id группы (отрицательное число) положите в `TELEGRAM_SUPPORT_CHAT_ID` в `/etc/catalog/site.env`, затем перезапустите `catalog-telegram-bot`. Пустое значение — зеркало молча выключено.
- Бот создаёт по теме на диалог; ответ оператора в теме сохраняется в диалог и приходит в виджет. Сообщения из других чатов, из общей темы без `message_thread_id` и от ботов игнорируются. В Telegram уходят только имя в названии темы, номер/статус/сумма заказа и текст сообщений — позиции заказа, адрес, телефон и email не отправляются.
- Доступность чата настраивается в админке во вкладке «Поддержка»: переключатель «Чат поддержки включён» и расписание по дням недели (московское время, интервалы только внутри одних суток). По умолчанию чат **выключен**, расписание Пн–Пт 10:00–19:00, Сб–Вс выходной. Вне расписания виджет показывает офлайн-блок, а публичные POST возвращают 403; история открытого диалога остаётся доступной. Изменения применяются без перезапуска сервера.
- Перед включением чата обновите политику конфиденциальности: сообщения переписки и ограниченные данные заказа передаются в Telegram, а контактные данные гостя (имя, email/телефон) хранятся в БД сайта.

`/etc/systemd/system/catalog-orders.service` — сервис заказов (своя БД, админка на 3002):

```ini
[Unit]
Description=KuklaMarket orders
After=network.target

[Service]
Type=simple
User=catalog
WorkingDirectory=/opt/catalog/mini-services/orders
EnvironmentFile=/etc/catalog/orders.env
Environment=NODE_ENV=production
ExecStart=/usr/local/bin/bun run start
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

```bash
systemctl daemon-reload
systemctl enable --now catalog-orders
```

Порт 3002 наружу не публикуется: админка заказов открывается из LAN
(`http://<ip-сервера>:3002`), вход — по паролю админки.

`/etc/systemd/system/catalog-voice.service` — сайдкар голосового поиска (tinyasr, `127.0.0.1:3004`):

```ini
[Unit]
Description=KuklaMarket voice-to-text (tinyasr)
After=network.target

[Service]
Type=simple
User=catalog
WorkingDirectory=/opt/catalog/services/voice-to-text
EnvironmentFile=/etc/catalog/voice.env
ExecStart=/opt/catalog/services/voice-to-text/.venv/bin/python -m uvicorn voice_service:app --host 127.0.0.1 --port 3004 --workers 1 --no-access-log
Restart=always
RestartSec=5
MemoryMax=512M
CPUQuota=400%

[Install]
WantedBy=multi-user.target
```

```bash
systemctl daemon-reload
systemctl enable --now catalog-voice
```

Автоматизация словаря хотвордов: `catalog-voice-context.service` + `.timer`
(ежечасно пересобирает `context-phrases.txt` из каталога от имени `catalog`),
`catalog-voice-reload.path` + `.service` (перезапуск сайдкара только при
изменении `context-phrases.txt`), `catalog-voice-misses.service`
+ `.timer` (еженедельный отчёт по промахам, пополнение `context-extra.txt` и
пересборка словаря `ExecStartPost`).

`/etc/systemd/system/catalog-voice-context.service`:

```ini
[Unit]
Description=Refresh voice search hotwords from catalog

[Service]
Type=oneshot
User=catalog
WorkingDirectory=/opt/catalog
EnvironmentFile=/etc/catalog/site.env
ExecStart=/usr/local/bin/bun run voice:context
```

`/etc/systemd/system/catalog-voice-context.timer`:

```ini
[Unit]
Description=Refresh voice search hotwords hourly

[Timer]
OnCalendar=hourly
RandomizedDelaySec=5min
Persistent=true

[Install]
WantedBy=timers.target
```

`/etc/systemd/system/catalog-voice-reload.path`:

```ini
[Unit]
Description=Restart voice-to-text when hotword dictionary changes

[Path]
PathChanged=/opt/catalog/services/voice-to-text/context-phrases.txt
Unit=catalog-voice-reload.service
TriggerLimitIntervalSec=60
TriggerLimitBurst=10

[Install]
WantedBy=multi-user.target
```

`/etc/systemd/system/catalog-voice-reload.service`:

```ini
[Unit]
Description=Restart voice-to-text after hotword dictionary update

[Service]
Type=oneshot
ExecStart=/bin/systemctl try-restart catalog-voice.service
```

`/etc/systemd/system/catalog-voice-misses.service` (журнал читается через
дополнительную группу `systemd-journal`, только для этого сервиса):

```ini
[Unit]
Description=Weekly voice search misses report and hotword top-up

[Service]
Type=oneshot
User=catalog
SupplementaryGroups=systemd-journal
WorkingDirectory=/opt/catalog
EnvironmentFile=/etc/catalog/site.env
ExecStart=/usr/local/bin/bun run voice:misses --days 7 --out /var/lib/catalog/voice-misses.txt --append
ExecStartPost=/usr/local/bin/bun run voice:context
```

`/etc/systemd/system/catalog-voice-misses.timer`:

```ini
[Unit]
Description=Weekly voice search misses report

[Timer]
OnCalendar=weekly
RandomizedDelaySec=30min
Persistent=true

[Install]
WantedBy=timers.target
```

```bash
systemctl daemon-reload
sudo -u catalog touch /opt/catalog/services/voice-to-text/context-extra.txt
systemctl enable --now catalog-voice-context.timer catalog-voice-reload.path catalog-voice-misses.timer
systemctl start catalog-voice-context.service     # первый словарь из каталога
```

`MemoryMax=512M` и `CPUQuota=400%` не дают распознаванию «съесть» память и
процессор сайта (пик памяти — ~130 МБ на процессор Python + Rust-воркер,
пик CPU — все 4 ядра на ~0.2–1 с на фразу). При старте сервис поднимает
воркер и ждёт готовности (~1 с). Если воркер упал, HTTP-слой перезапускает
его на следующем запросе.
Порт 3004 наружу не публикуется: сайт ходит в сайдкар с `127.0.0.1`, а
публичный маршрут `/api/voice/transcribe` ограничен лимитом 6 запросов/мин на
IP и размером аудио 1 МБ. Порядок выката: сначала `catalog-voice`, затем
пересборка и рестарт `catalog-site`.

### 6.2 Тонкости standalone и хранилища

- `bun run start` (сайт) запускает `.next/standalone/server.js` из корня
  репозитория, берёт `PORT` и `HOSTNAME` из окружения (по умолчанию `3000` /
  `127.0.0.1`).
- Standalone отдаёт **свой** каталог `public`, а не `public/` репозитория.
  `next build` перечисляет `public/` один раз при старте сервера, поэтому
  файлы, добавленные позже (импорт, загрузка в CMS), отдавались бы 404.
  Поэтому в prod каталог файлов задаётся явно и **один** на оба сервиса:

  ```ini
  # /etc/catalog/site.env
  PUBLIC_DIR=/var/lib/catalog/public
  # /etc/catalog/importer.env
  STORAGE_DRIVER=local
  LOCAL_UPLOAD_DIR=/var/lib/catalog/public/images/uploads
  ```

  Сайт пишет туда фото из CMS (`POST /api/upload`, `POST /api/upload/hero`),
  importer — фото товаров, а `GET /images/<path>` отдаёт всё, что там есть.
  Каталог переживает пересборку:

  ```bash
  install -d -o catalog -g catalog /var/lib/catalog/public/images/uploads
  # после сборки — статические картинки из репозитория в тот же каталог:
  cp -r /opt/catalog/public/. /var/lib/catalog/public/
  ```
- Альтернатива — S3/MinIO (`STORAGE_DRIVER=s3`): файлы отдаёт CDN, а
  `PUBLIC_STORAGE_URL` сайта совпадает с префиксом importer'а.
- Воркер (`worker:prod` → `tsx src/worker/index.ts`) нужен для обычного
  импорта URL через очередь BullMQ. Сбор карточки из нескольких источников
  (`/api/sources/collect`) идёт **синхронно** через API importer'а и очередь не
  использует — но без воркера обычный импорт не работает.

---

## 7. Обратный прокси (OPNsense)

**nginx на этом сервере не устанавливается.** Точка входа снаружи — nginx на
OPNsense: он снимает TLS, проксирует на сайт и закрывает origin от внешнего
мира (см. `docs/security.md`). На сервере Apache выключен
(`systemctl disable --now apache2`), наружу открыт только SSH из LAN.

Server-блок OPNsense (nginx) для `zetashop.top`:

```nginx
server {
    server_name zetashop.top;

    location / {
        proxy_pass http://192.168.1.119:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;

        # Адрес ближайшего прокси ($remote_addr) — приложение определяет по
        # нему, запрос из интернета или из LAN. $http_cf_connecting_ip пуст
        # для клиентов вне Cloudflare, поэтому X-Real-IP подставляем всегда.
        proxy_set_header X-Real-IP $remote_addr;

        # IP клиента по версии Cloudflare — для белого списка и логов.
        proxy_set_header X-Forwarded-For $http_cf_connecting_ip;

        client_max_body_size 10m;    # загрузка фото в CMS
        proxy_read_timeout 300s;     # долгие операции importer'а через прокси сайта
    }
}
```

- Наружу проксируется только сайт (`192.168.1.119:3000`).
- Порты 3001 (importer) и 6379 (Redis) в прокси не попадают и наружу не
  открыты — importer слушает `127.0.0.1:3001`.
- `/api/importer/*` — прокси сайта к importer'у: браузер ходит только туда,
  подпись HMAC ставит сервер сайта.
- `?admin=1`, `/api/internal/*` и другие внутренние маршруты снаружи
  отсекаются **в коде приложения** (`src/lib/access-control.ts`,
  `src/lib/internal-auth.ts`): плагин nginx в OPNsense не умеет фильтровать
  по query-строке. Поэтому nginx не содержит правил по `$args`.
- `www.zetashop.top` — отдельный сайт (Vaultwarden), к магазину не относится.
- **Обязательное правило WAN:** 443/80 на OPNsense принимаются только с
  IP-диапазонов Cloudflare (`docs/security.md` §2.1). Пока origin открыт всему
  интернету, белый список доверенных IP (`ADMIN_TRUSTED_IPS`) можно обойти
  подделкой заголовков прокси.

---

## 8. Проверка после развёртывания

1. **Сервисы подняты:**

   ```bash
   systemctl is-active catalog-site catalog-importer catalog-worker
   ```

2. **Health importer'а** (SQLite, Redis, хранилище):

   ```bash
   curl -s http://127.0.0.1:3001/api/health
   # {"status":"ok","checks":{"sqlite":{"status":"ok"},"redis":{"status":"ok"},"storage":{"status":"ok"}}}
   ```

   Если `storage` не `ok` — importer не видит бакет S3 (`HeadBucket`) или
   каталог `local` недоступен на запись.

3. **Сайт отвечает:** `curl -I http://192.168.1.119:3000/` → 200.

   **Голосовой поиск (если включён):**

   ```bash
   systemctl is-active catalog-voice
   curl -s http://127.0.0.1:3004/health
   # {"status":"ok","model":"small","ready":true}
   ```

   На `https://zetashop.top` в шапке видна кнопка микрофона (на LAN по
   `http://192.168…` она скрыта — браузер не даёт микрофон без HTTPS);
   фраза «кукла барби» заполняет строку поиска и запускает поиск.

4. **Внутренний API не торчит наружу:** `curl -i https://zetashop.top/api/internal/catalog/products` → 404.

5. **Функциональная проверка новой фичи** (в админке):

   - открыть черновик товара → «Ссылки на источники» → добавить ссылку
     (Amazon / YouLoveIt / ToyByToy) → «Собрать карточку»;
   - дождаться «Собрано N из M», проверить, что имя/описание переключаются
     переключателем «Источник:», а галерея пополнилась фото;
   - в логах сайта не должно быть строк про «отклонено фото» — значит, реальные
     файлы проходят проверку URL/`sha256`.

   ```bash
   journalctl -u catalog-site -n 200 --no-pager | grep -i 'отклонено фото'
   journalctl -u catalog-importer -n 200 --no-pager
   ```

6. **Фото видны витрине:** URL файла из `ProductImage` открывается (локальный
   путь `/images/uploads/<sha>.webp` — через OPNsense, S3 — через публичный
   bucket). Проверка, что отдаются и файлы, появившиеся **после** старта
   сервера (главный сюрприз Next 16):

   ```bash
   sudo -u catalog bash -c 'printf probe > /var/lib/catalog/public/images/uploads/probe.webp'
   curl -s -o /dev/null -w '%{http_code} %{content_type}\n' \
     http://192.168.1.119:3000/images/uploads/probe.webp     # ожидается 200 image/webp
   sudo -u catalog rm -f /var/lib/catalog/public/images/uploads/probe.webp
   ```

7. **Чек-лист выпуска чата поддержки:**

   - `catalog-telegram-bot` перезапущен и видит `TELEGRAM_SUPPORT_CHAT_ID`; бот — администратор форум-группы с правом управления темами;
   - в админке вкладка «Поддержка» открывается, настройки доступности сохраняются и переживают перезапуск сайта;
   - чат по умолчанию выключен: кнопки виджета на витрине нет, `POST /api/support/conversations` → 403;
   - после включения и расписания на текущее московское время виджет появляется без перезагрузки страницы; вне расписания — офлайн-блок и 403 на публичные POST;
   - политика конфиденциальности обновлена: переписка и лимитированные данные заказа (номер, статус, сумма) уходят в Telegram, контакты и состав заказа — нет.

---

## 9. Откат

1. Код: `git checkout <предыдущий коммит> && git pull` → пересборка и
   перезапуск сервисов (§5, §6).
2. БД откатывать **не нужно**: миграция `add_product_source` только создаёт
   новую таблицу, старый код её не читает. Удалять таблицу вручную не нужно.
3. Если откатываетесь на версию до этапа 9 — проверьте, что importer не
   оставил «полузаписанные» строки в своей БД; это его собственная БД, каталог
   сайта не затронут.

---

## 10. Известные ограничения

- Гонка сборов между двумя инстансами сайта на одном файле БД не защищена:
  транзакция (`BEGIN IMMEDIATE`) работает внутри одного процесса, но два
  процесса Prisma на SQLite дедуп не сериализуют. На проде сайт — один
  инстанс.
- URL фото проверяется по префиксу `PUBLIC_STORAGE_URL`: сменили S3-бакет —
  меняйте переменную у обоих сервисов одновременно, иначе фото будут
  отвергнуты как «чужой файл».
- Стадия перевода — мягкая: без настроенного провайдера карточка импортируется
  без перевода, ошибка одного источника не срывает остальные.
- Next 16 перечисляет `public/` один раз при старте сервера: файлы, добавленные
  после старта, отдаёт route handler `GET /images/<path>` (читает `PUBLIC_DIR`).
  Файлы вне `images/` (например, `public/logo.svg`) таким маршрутом не
  отдаются — они попадают в сборку и доступны как статика.
