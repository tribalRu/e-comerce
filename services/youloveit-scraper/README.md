# YouLoveIt scraper

Python-сайдкар importer'а для статей `youloveit.com`. Сайт проверяет
TLS-отпечаток клиента, поэтому HTML загружается через `curl_cffi` с
`impersonate="chrome"`. Разбор страницы не зависит от сети и вынесен в
чистую функцию `parse_page(html, page_url)`.

## Установка

### Windows

```powershell
cd services/youloveit-scraper
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

Интерпретатор по умолчанию: `services/youloveit-scraper/.venv/Scripts/python.exe`.
Его можно переопределить переменной `YOULOVEIT_PYTHON`.

### Debian 13

```bash
apt install python3-venv
cd services/youloveit-scraper
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

`.venv` создаётся на сервере и не копируется с Windows: бинарники и shebang
различаются. Для тестов дополнительно:

```bash
.venv/bin/pip install -r requirements-dev.txt
```

## Запуск

Ручной режим (скачивает картинки и дописывает метаданные в JSON):

```bash
.venv/bin/python youloveit_scraper.py "https://www.youloveit.com/dolls/..."
```

Флаги `--outdir` и `--json` сохранены. В папку `--outdir` создаётся
подкаталог с названием статьи.

Режим для importer'а — один JSON-объект в stdout, без файлов и без
скачивания картинок:

```bash
.venv/bin/python youloveit_scraper.py --stdout-json -- "https://www.youloveit.com/dolls/..."
```

Разделитель `--` не даёт URL, начинающемуся с `-`, стать флагом. Логи идут
только в stderr, без эмодзи. Код выхода — 0, даже если в JSON описана
ошибка.

## JSON-контракт

Успех:

```json
{
  "ok": true,
  "url": "https://www.youloveit.com/dolls/...html",
  "title": "Название статьи",
  "release_date": "October 1, 2026",
  "price": { "amount": 33.0, "currency": "USD" },
  "description": "текст абзацев до блока ссылок",
  "items": [
    {
      "title": "Название куклы",
      "key": "nazvanie-kukly",
      "image_urls": ["https://www.youloveit.com/uploads/..."],
      "credited_image_urls": [],
      "retailer_urls": ["https://amzn.to/..."]
    }
  ],
  "extra_image_urls": []
}
```

`release_date`, `price` и `description` могут быть `null`. `items` непустой:
одна кукла — один элемент, страница линейки — элемент на каждый раздел.
`extra_image_urls` — фото вне разделов (например, подписанные фото
коллекционеров на странице линейки). В `image_urls` попадают только
основные фото в порядке страницы; `credited_image_urls` — фото после
подписей «Photos from…», «First look from…» и т.п.

Ошибка:

```json
{
  "ok": false,
  "error": {
    "kind": "rate_limited",
    "status": 429,
    "message": "источник ограничил частоту запросов"
  }
}
```

| `kind` | Причина |
|---|---|
| `rate_limited` | HTTP 429 |
| `blocked` | HTTP 403 или challenge-страница |
| `upstream` | HTTP 5xx или другой неожиданный статус |
| `network` | таймаут, DNS, обрыв соединения |
| `not_found` | HTTP 404 |
| `invalid` | нет `h1`, нет ссылки на товар, разбор не удался |

## Правила разбора

- Заголовок статьи — `h1`. Название раздела линейки — текст перед блоком
  «You can get it here:».
- Основная ссылка ритейлера — «You can get it here:» или «You can get …
  doll here:». Региональные «Collectors from …» не создают отдельный товар.
  Несколько товаров = два и более различных основных URL.
- Фото: `a[href]` на файл, иначе путь без `/medium/`. Только
  `youloveit.com` и `/uploads/`, абсолютные URL, порядок страницы, без
  дублей (миниатюра и оригинал — одна картинка).
- Картинки внутри ссылки на HTML-статью и внутри блока Related News не
  считаются фото товара. Текстовые маркеры `MBegin:`/`dle_image_begin:` не
  являются картинками.
- Цена — строка «Price: $33.00»; отсутствие цены не ошибка.
- Фикстуры в `fixtures/` — gzip-HTML живых страниц без `<script>`, `<style>`
  и счётчиков. Тесты работают офлайн.

## Тесты

```powershell
.\.venv\Scripts\python.exe -m pytest
```

```bash
.venv/bin/python -m pytest
```

Тесты не делают сетевых запросов: разбирают gzip-фикстуры и синтетические
страницы.
