"""Скрапер страниц YouLoveIt.

Два режима:

* ``--stdout-json`` — один JSON-объект в stdout, без файлов и скачивания.
  Используется importer'ом: Python вызывается дочерним процессом, а логи
  уходят в stderr. Код выхода 0, даже если в JSON описана ошибка.
* Ручной режим (без флага) — скачивает картинки в ``--outdir`` и дописывает
  метаданные в ``--json``. Сохранён для обратной совместимости.

``parse_page`` не ходит в сеть и не трогает файловую систему: на вход
приходит HTML и URL страницы, на выходе — нормализованный словарь.
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import re
import sys
import unicodedata
from dataclasses import dataclass, field
from typing import Any, Iterable, Iterator
from urllib.parse import urljoin, urlsplit, urlunsplit

import curl_cffi
from bs4 import BeautifulSoup, NavigableString, Tag

LOGGER = logging.getLogger("youloveit")

IMAGE_EXTENSIONS = (".jpg", ".jpeg", ".png", ".webp")
MARKER_RE = re.compile(r"^(?:MBegin:|dle_image_begin:|MEnd$|dle_image_end$)")
CAPTION_RE = re.compile(
    r"^(?:"
    r"new pictures? from|"
    r"photos? from|"
    r"pictures? from|"
    r"first look from|"
    r"in real life photos? from|"
    r"photos? of the boxes? from|"
    r"irl photos?|"
    r"updated with photos?"
    r")",
    re.IGNORECASE,
)
# Маркер магазина: «You can get it here:» (старая разметка) и «You can get it»
# (на живом сайте слово «here» стало ссылкой, двоеточие убрано).
# Короткий текст без точки — это именно маркер, а не обычная фраза.
MAIN_RETAILER_RE = re.compile(r"^you can get\b[^.?!]{0,60}$", re.IGNORECASE)
# shortcut: региональный маркер ждёт старой разметки «… can get it here:»;
# при жалобах админа — разрешить такую же ссылку на слове «here».
REGIONAL_RETAILER_RE = re.compile(r"^collectors from .+ can get it here:$", re.IGNORECASE)
PRICE_RE = re.compile(r"^price:\s*(.+)$", re.IGNORECASE)
RELEASE_DATE_RE = re.compile(r"^release date:\s*(.+)$", re.IGNORECASE)
IMAGE_FILE_RE = re.compile(r"\.(?:jpe?g|png|webp)$", re.IGNORECASE)

CONTENT_SELECTORS = (
    "article.fullstory div.post_content",
    "#dle-content article div.post_content",
    "article.fullstory",
    "#dle-content",
)

BLOCKED_MARKERS = (
    "just a moment",
    "attention required",
    "cf-challenge",
    "challenge-platform",
    "access denied",
    "captcha",
)

# DLE-конфиг `dle_captcha_type` в инлайн-JS есть на каждой странице сайта,
# поэтому слово «captcha» в теле HTML не признак блокировки — только в заголовке.
BLOCKED_HTML_MARKERS = tuple(marker for marker in BLOCKED_MARKERS if marker != "captcha")


class ScrapeError(Exception):
    """Ошибка получения или разбора страницы.

    ``kind`` — машинный код для importer'а: ``rate_limited``, ``blocked``,
    ``upstream``, ``network``, ``not_found`` или ``invalid``.
    """

    def __init__(self, kind: str, message: str, status: int | None = None) -> None:
        super().__init__(message)
        self.kind = kind
        self.message = message
        self.status = status


# ---------------------------------------------------------------------------
# Разбор страницы (без сети и файлов)
# ---------------------------------------------------------------------------


@dataclass
class _Event:
    kind: str  # text | link | img
    text: str | None = None
    href: str | None = None
    image: Tag | None = None


@dataclass
class _RetailerBlock:
    index: int
    title_before: str | None
    main_url: str
    retailer_urls: list[str] = field(default_factory=list)
    photo_start: int = 0


def parse_page(html: str, page_url: str) -> dict[str, Any]:
    """Разбирает HTML статьи YouLoveIt и возвращает словарь без ``ok``.

    Чистая функция: не делает сетевых запросов и не пишет файлов. При
    отсутствии заголовка или товарной ссылки бросает ``ScrapeError`` с
    ``kind="invalid"``.
    """

    if not isinstance(html, str) or not html.strip():
        raise ScrapeError("invalid", "страница пустая")

    try:
        soup = BeautifulSoup(html, "lxml")
    except Exception as exc:  # pragma: no cover - зависит от lxml
        raise ScrapeError("invalid", "HTML не удалось разобрать") from exc

    heading = soup.find("h1")
    title = _normalize_space(heading.get_text(" ", strip=True)) if heading else ""
    if not title:
        raise ScrapeError("invalid", "на странице не найден заголовок h1")

    content = _find_content(soup)
    if content is None:
        raise ScrapeError("invalid", "на странице не найден текст статьи")

    events = list(_iter_events(content))
    blocks = _find_retailer_blocks(events)
    if not blocks:
        raise ScrapeError("invalid", "на странице не найдена ссылка на товар")

    main_urls = _unique([block.main_url for block in blocks])
    release_date = _extract_release_date(events)
    price = _extract_price(events)
    description = _extract_description(events, blocks[0].index)

    used: set[str] = set()

    if len(main_urls) == 1:
        block = _pick_section_block(events, blocks, main_urls[0])
        main_images, credited_images = _single_product_images(events, block.index)
        used.update(_image_key(url) for url in main_images)
        used.update(_image_key(url) for url in credited_images)
        items = [
            _build_item(
                title=title,
                image_urls=main_images,
                credited_image_urls=credited_images,
                retailer_urls=block.retailer_urls,
            )
        ]
    else:
        items = []

        for main_url in main_urls:
            block = _pick_section_block(events, blocks, main_url)
            image_urls, _ = _collect_photo_run(events, block.photo_start)
            if not image_urls:
                # Photos of a section can stand before its title or retailer
                # links: take every image between the neighbouring blocks.
                previous = max(
                    (other.index for other in blocks if other.index < block.index),
                    default=-1,
                )
                following = [other.index for other in blocks if other.index > block.index]
                stop = min(following) if following else len(events)
                image_urls = _unique(
                    [
                        url
                        for event in events[previous + 1 : stop]
                        if (url := _event_image_url(event))
                    ]
                )
            # A section never repeats photos already taken by an earlier one.
            image_urls = [url for url in image_urls if _image_key(url) not in used]
            used.update(_image_key(url) for url in image_urls)

            items.append(
                _build_item(
                    title=block.title_before or title,
                    image_urls=image_urls,
                    # Подписанные фото на странице линейки не принадлежат
                    # конкретному разделу: они уходят в extra_image_urls.
                    credited_image_urls=[],
                    retailer_urls=block.retailer_urls,
                )
            )

    _ensure_unique_keys(items)

    extra_image_urls = [
        url
        for url in _all_page_images(events)
        if _image_key(url) not in used
    ]

    return {
        "url": page_url,
        "title": title,
        "release_date": release_date,
        "price": price,
        "description": description,
        "items": items,
        "extra_image_urls": _unique(extra_image_urls),
    }


def _normalize_space(value: str) -> str:
    return " ".join(value.split())


def _find_content(soup: BeautifulSoup) -> Tag | None:
    for selector in CONTENT_SELECTORS:
        node = soup.select_one(selector)
        if node is not None:
            return node

    return None


def _iter_events(node: Tag) -> Iterator[_Event]:
    for child in node.children:
        if isinstance(child, NavigableString):
            text = _normalize_space(str(child))
            if text:
                yield _Event("text", text=text)
            continue

        if not isinstance(child, Tag):
            continue

        if child.name in {"script", "style", "noscript"}:
            continue

        if _in_related_block(child, node):
            continue

        if child.name == "a":
            image = child.find("img")
            yield _Event("link", href=child.get("href"), image=image)
            continue

        if child.name == "img":
            yield _Event("img", image=child)
            continue

        yield from _iter_events(child)


def _in_related_block(node: Tag, content: Tag) -> bool:
    """Картинки внутри Related News — не фото товара."""

    current: Tag | None = node
    while current is not None and current is not content:
        classes = " ".join(current.get("class") or []).lower()
        identifier = str(current.get("id") or "").lower()
        if "related" in classes or "related" in identifier:
            return True

        for heading in current.find_all(["h1", "h2", "h3", "h4"], recursive=False):
            if heading.get_text(" ", strip=True).lower().startswith("related"):
                return True

        parent = current.parent
        current = parent if isinstance(parent, Tag) else None

    return False


def _find_retailer_blocks(events: list[_Event]) -> list[_RetailerBlock]:
    blocks = _collect_blocks(events, MAIN_RETAILER_RE)
    if blocks:
        return blocks

    # Статья без основной ссылки: берём региональную («Collectors from Canada …»).
    return _collect_blocks(events, REGIONAL_RETAILER_RE)


def _collect_blocks(events: list[_Event], marker: re.Pattern[str]) -> list[_RetailerBlock]:
    blocks: list[_RetailerBlock] = []

    for index, event in enumerate(events):
        if event.kind != "text" or not event.text:
            continue
        if not marker.match(event.text):
            continue

        cursor = index + 1
        retailer_urls: list[str] = []
        main_url: str | None = None

        while cursor < len(events):
            current = events[cursor]

            if current.kind == "text" and current.text:
                text = current.text
                if MARKER_RE.match(text) or PRICE_RE.match(text) or RELEASE_DATE_RE.match(text):
                    cursor += 1
                    continue
                if REGIONAL_RETAILER_RE.match(text) or text.lower().startswith("collectors from"):
                    cursor += 1
                    continue
                break

            if current.kind == "link":
                href = (current.href or "").strip()
                if not href:
                    cursor += 1
                    continue
                if _is_image_file(href):
                    break
                if href not in retailer_urls:
                    retailer_urls.append(href)
                if main_url is None:
                    main_url = href
                cursor += 1
                continue

            if current.kind == "img":
                break

            cursor += 1

        if main_url is None:
            continue

        blocks.append(
            _RetailerBlock(
                index=index,
                title_before=_previous_text(events, index),
                main_url=main_url,
                retailer_urls=retailer_urls,
                photo_start=cursor,
            )
        )

    return blocks


def _previous_text(events: list[_Event], index: int) -> str | None:
    for cursor in range(index - 1, -1, -1):
        event = events[cursor]
        if event.kind != "text" or not event.text:
            continue
        text = event.text
        if MARKER_RE.match(text) or PRICE_RE.match(text) or RELEASE_DATE_RE.match(text):
            continue
        if MAIN_RETAILER_RE.match(text) or REGIONAL_RETAILER_RE.match(text):
            continue
        if CAPTION_RE.match(text):
            continue
        return text

    return None


def _pick_section_block(
    events: list[_Event],
    blocks: list[_RetailerBlock],
    main_url: str,
) -> _RetailerBlock:
    """Блок раздела: у него после ссылок есть фотографии.

    На странице линейки тот же URL встречается в списке в начале статьи,
    но фотографий там нет — берём блок с непустым рядом фото.
    """

    candidates = [block for block in blocks if block.main_url == main_url]
    for block in candidates:
        image_urls, _ = _collect_photo_run(events, block.photo_start)
        if image_urls:
            return block

    return candidates[-1]


def _collect_photo_run(events: list[_Event], start: int) -> tuple[list[str], int]:
    """Непрерывный ряд фото после блока ссылок.

    Останавливается на первой текстовой строке (кроме маркеров, цены и даты).
    Возвращает URL и индекс, на котором ряд закончился.
    """

    urls: list[str] = []
    cursor = start

    while cursor < len(events):
        event = events[cursor]

        if event.kind == "text" and event.text:
            text = event.text
            if MARKER_RE.match(text) or PRICE_RE.match(text) or RELEASE_DATE_RE.match(text):
                cursor += 1
                continue
            break

        url = _event_image_url(event)
        if url:
            urls.append(url)
        cursor += 1

    return _unique(urls), cursor


def _single_product_images(
    events: list[_Event],
    block_index: int,
) -> tuple[list[str], list[str]]:
    """Основные фото — до первой подписи, остальные — credited."""

    main: list[str] = []
    credited: list[str] = []
    in_credited = False

    for event in events[block_index + 1 :]:
        if event.kind == "text" and event.text:
            text = event.text
            if MARKER_RE.match(text) or PRICE_RE.match(text) or RELEASE_DATE_RE.match(text):
                continue
            if CAPTION_RE.match(text):
                in_credited = True
            continue

        url = _event_image_url(event)
        if not url:
            continue

        if in_credited:
            credited.append(url)
        else:
            main.append(url)

    return _unique(main), _unique(credited)


def _all_page_images(events: list[_Event]) -> list[str]:
    urls: list[str] = []

    for event in events:
        url = _event_image_url(event)
        if url:
            urls.append(url)

    return _unique(urls)


def _event_image_url(event: _Event) -> str | None:
    if event.kind == "link":
        href = (event.href or "").strip()
        if not href or not _is_image_file(href):
            # Картинка внутри ссылки на HTML-статью — не фото товара.
            return None
        return _resolve_image_url(href)

    if event.kind == "img" and event.image is not None:
        source = (
            event.image.get("src")
            or event.image.get("data-src")
            or event.image.get("data-original")
        )
        return _resolve_image_url(source)

    return None


def _is_image_file(url: str) -> bool:
    path = urlsplit(url).path
    return bool(IMAGE_FILE_RE.search(path))


def _resolve_image_url(value: str | None) -> str | None:
    if not value:
        return None

    absolute = urljoin("https://www.youloveit.com/", value.strip())
    parsed = urlsplit(absolute)
    host = (parsed.hostname or "").lower()

    if host != "youloveit.com" and not host.endswith(".youloveit.com"):
        return None
    if not parsed.path.startswith("/uploads/"):
        return None
    if not IMAGE_FILE_RE.search(parsed.path):
        return None

    path = parsed.path.replace("/medium/", "/")

    return urlunsplit((parsed.scheme or "https", parsed.netloc, path, parsed.query, ""))


def _unique(urls: Iterable[str]) -> list[str]:
    result: list[str] = []
    seen: set[str] = set()

    for url in urls:
        key = _image_key(url)
        if key in seen:
            continue
        seen.add(key)
        result.append(url)

    return result


def _image_key(url: str) -> str:
    parsed = urlsplit(url)
    return f"{parsed.hostname or ''}{parsed.path.replace('/medium/', '/')}{parsed.query}"


def _build_item(
    title: str,
    image_urls: list[str],
    credited_image_urls: list[str],
    retailer_urls: list[str],
) -> dict[str, Any]:
    return {
        "title": title,
        "key": _slugify(title),
        "image_urls": image_urls,
        "credited_image_urls": credited_image_urls,
        "retailer_urls": _unique(retailer_urls),
    }


def _slugify(title: str, max_length: int = 60) -> str:
    ascii_title = (
        unicodedata.normalize("NFKD", title).encode("ascii", "ignore").decode("ascii")
    )
    slug = re.sub(r"[^a-z0-9]+", "-", ascii_title.lower()).strip("-")
    if not slug:
        slug = "item"

    return slug[:max_length].rstrip("-") or "item"


def _ensure_unique_keys(items: list[dict[str, Any]]) -> None:
    seen: set[str] = set()

    for item in items:
        base = item["key"]
        key = base
        suffix = 2

        while key in seen:
            tail = f"-{suffix}"
            key = f"{base[: 60 - len(tail)].rstrip('-')}{tail}"
            suffix += 1

        item["key"] = key
        seen.add(key)


def _extract_description(events: list[_Event], first_block_index: int) -> str | None:
    parts: list[str] = []

    for event in events[:first_block_index]:
        if event.kind != "text" or not event.text:
            continue
        text = event.text
        if MARKER_RE.match(text) or PRICE_RE.match(text) or RELEASE_DATE_RE.match(text):
            continue
        if CAPTION_RE.match(text):
            continue
        parts.append(text)

    description = _normalize_space(" ".join(parts))

    return description or None


def _extract_release_date(events: list[_Event]) -> str | None:
    for event in events:
        if event.kind != "text" or not event.text:
            continue
        match = RELEASE_DATE_RE.match(event.text)
        if match:
            value = _normalize_space(match.group(1))
            return value or None

    return None


def _extract_price(events: list[_Event]) -> dict[str, Any] | None:
    for event in events:
        if event.kind != "text" or not event.text:
            continue
        match = PRICE_RE.match(event.text)
        if not match:
            continue
        return _parse_price(match.group(1))

    return None


def _parse_price(value: str) -> dict[str, Any] | None:
    amount = _parse_amount(value)
    if amount is None:
        return None

    currency = _parse_currency(value) or "USD"

    return {"amount": amount, "currency": currency}


def _parse_amount(value: str) -> float | None:
    digits = re.sub(r"[^\d.,-]", "", value)
    if not re.search(r"\d", digits):
        return None

    decimal = re.search(r"([.,])(\d{1,2})$", digits)
    if decimal:
        whole = re.sub(r"[.,]", "", digits[: -len(decimal.group(0))])
        normalized = f"{whole}.{decimal.group(2)}"
    else:
        normalized = re.sub(r"[.,]", "", digits)

    try:
        amount = float(normalized)
    except ValueError:
        return None

    return amount if amount >= 0 else None


CURRENCY_SYMBOLS = (
    ("US$", "USD"),
    ("$", "USD"),
    ("€", "EUR"),
    ("£", "GBP"),
    ("¥", "JPY"),
    ("₽", "RUB"),
)


def _parse_currency(value: str) -> str | None:
    for symbol, code in CURRENCY_SYMBOLS:
        if symbol in value:
            return code

    match = re.search(r"\b([A-Za-z]{3})\b", value)
    if match:
        return match.group(1).upper()

    return None


# ---------------------------------------------------------------------------
# Сеть и CLI
# ---------------------------------------------------------------------------


def fetch_page(page_url: str, timeout: int = 30) -> str:
    """Загружает HTML через curl_cffi и классифицирует HTTP-ошибки."""

    LOGGER.info("Запрос страницы: %s", page_url)

    try:
        response = curl_cffi.get(page_url, impersonate="chrome", timeout=timeout)
    except Exception as exc:
        raise ScrapeError("network", f"сетевая ошибка: {type(exc).__name__}") from exc

    status = int(response.status_code)
    if status == 429:
        raise ScrapeError("rate_limited", "источник ограничил частоту запросов", status)
    if status == 403:
        raise ScrapeError("blocked", "источник заблокировал запрос", status)
    if status == 404:
        raise ScrapeError("not_found", "страница не найдена", status)
    if status >= 500:
        raise ScrapeError("upstream", f"источник вернул HTTP {status}", status)
    if status != 200:
        raise ScrapeError("upstream", f"неожиданный HTTP {status}", status)

    html = response.text
    if _looks_blocked(html):
        raise ScrapeError("blocked", "источник вернул challenge-страницу", status)

    return html


def _looks_blocked(html: str) -> bool:
    head = html[:5000].lower()
    title_match = re.search(r"<title[^>]*>(.*?)</title>", head, re.DOTALL)
    title = title_match.group(1) if title_match else ""

    if any(marker in title for marker in BLOCKED_MARKERS):
        return True

    return any(marker in head for marker in BLOCKED_HTML_MARKERS)


def _configure_logging() -> None:
    """Логи — только в stderr, без эмодзи и цветов."""

    handler = logging.StreamHandler(stream=sys.stderr)
    handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))

    root = logging.getLogger()
    root.handlers.clear()
    root.addHandler(handler)
    root.setLevel(logging.INFO)


def _sanitize_filename(name: str) -> str:
    return re.sub(r"[^a-zA-Z0-9_\-]", "_", name)[:50].strip("_") or "item"


def _download_images(image_urls: list[str], folder_name: str) -> int:
    if not os.path.exists(folder_name):
        os.makedirs(folder_name, exist_ok=True)
        LOGGER.info("Создана папка: %s", folder_name)

    downloaded = 0

    for url in image_urls:
        try:
            filename = os.path.basename(urlsplit(url).path)
            if not filename:
                continue

            filepath = os.path.join(folder_name, filename)
            if os.path.exists(filepath):
                LOGGER.info("Файл уже существует: %s", filename)
                continue

            LOGGER.info("Скачивание: %s", filename)
            response = curl_cffi.get(url, impersonate="chrome", timeout=30)
            response.raise_for_status()

            with open(filepath, "wb") as file:
                file.write(response.content)

            downloaded += 1
        except Exception as exc:
            LOGGER.error("Ошибка при скачивании %s: %s", url, exc)

    LOGGER.info("Скачивание завершено. Новых файлов: %d", downloaded)

    return downloaded


def _legacy_image_urls(data: dict[str, Any]) -> list[str]:
    urls: list[str] = []
    for item in data["items"]:
        urls.extend(item["image_urls"])
        urls.extend(item["credited_image_urls"])
    urls.extend(data.get("extra_image_urls") or [])

    return _unique(urls)


def _run_stdout_json(page_url: str) -> int:
    try:
        html = fetch_page(page_url)
        data = parse_page(html, page_url)
        payload: dict[str, Any] = {"ok": True, **data}
    except ScrapeError as exc:
        payload = {
            "ok": False,
            "error": {
                "kind": exc.kind,
                "status": exc.status,
                "message": exc.message,
            },
        }
    except Exception:
        LOGGER.exception("Непредвиденная ошибка разбора")
        payload = {
            "ok": False,
            "error": {
                "kind": "invalid",
                "status": None,
                "message": "непредвиденная ошибка разбора страницы",
            },
        }

    print(json.dumps(payload, ensure_ascii=False, separators=(",", ":")))

    return 0


# ---------------------------------------------------------------------------
# Поиск кандидатов (этап 9)
# ---------------------------------------------------------------------------

# Страницы статей youloveit: https://www.youloveit.com/<раздел>/<id>-<slug>.html
ARTICLE_URL_RE = re.compile(
    r"^https?://(?:www\.)?youloveit\.com/[a-z0-9-]+/\d+-[a-z0-9-]+\.html$",
    re.IGNORECASE,
)

SEARCH_URL_TEMPLATE = "https://www.youloveit.com/index.php?do=search&subaction=search&story={query}"


def parse_search_results(html: str, limit: int = 10) -> list[dict[str, Any]]:
    """Разбирает выдачу поиска YouLoveIt (без сети).

    Возвращает список кандидатов: {url, title, image}. URL только статей
    (не разделов и не служебных страниц). Пустой результат — не ошибка.
    """

    if not isinstance(html, str) or not html.strip():
        return []

    try:
        soup = BeautifulSoup(html, "lxml")
    except Exception:  # pragma: no cover - зависит от lxml
        return []

    results: list[dict[str, Any]] = []
    seen_urls: set[str] = set()

    for anchor in soup.find_all("a", href=True):
        href = anchor.get("href") or ""
        absolute = urljoin("https://www.youloveit.com/", href)
        if not ARTICLE_URL_RE.match(absolute):
            continue
        if absolute in seen_urls:
            continue

        image = anchor.find("img")
        title = (
            (image.get("alt") if image else None)
            or anchor.get("title")
            or anchor.get_text(" ", strip=True)
            or ""
        ).strip()
        if not title:
            continue

        seen_urls.add(absolute)
        thumbnail = image.get("src") or image.get("data-src") if image else None
        results.append(
            {
                "url": absolute,
                "title": title[:300],
                "image": urljoin(absolute, thumbnail) if thumbnail else None,
            }
        )
        if len(results) >= limit:
            break

    return results


def _run_search(query: str, limit: int) -> int:
    try:
        from urllib.parse import quote

        search_url = SEARCH_URL_TEMPLATE.format(query=quote(query))
        html = fetch_page(search_url)
        results = parse_search_results(html, limit=limit)
        payload: dict[str, Any] = {"ok": True, "results": results}
    except ScrapeError as exc:
        payload = {
            "ok": False,
            "error": {
                "kind": exc.kind,
                "status": exc.status,
                "message": exc.message,
            },
        }
    except Exception:
        LOGGER.exception("Непредвиденная ошибка поиска")
        payload = {
            "ok": False,
            "error": {
                "kind": "invalid",
                "status": None,
                "message": "непредвиденная ошибка поиска",
            },
        }

    print(json.dumps(payload, ensure_ascii=False, separators=(",", ":")))

    return 0


def _run_legacy(args: argparse.Namespace) -> int:
    try:
        html = fetch_page(args.url)
        data = parse_page(html, args.url)
    except ScrapeError as exc:
        LOGGER.error("Не удалось обработать страницу: %s", exc.message)
        return 1

    image_urls = _legacy_image_urls(data)
    legacy = {
        "url": data["url"],
        "title": data["title"],
        "release_date": data["release_date"],
        "image_urls": image_urls,
    }

    print("=" * 50)
    print(f"Страница: {legacy['title']}")
    print(f"Дата релиза: {legacy['release_date']}")
    print(f"Найдено уникальных картинок: {len(image_urls)}")
    print("=" * 50)

    folder = os.path.join(args.outdir, _sanitize_filename(data["title"]))
    _download_images(image_urls, folder)

    all_results: list[dict[str, Any]] = []
    if os.path.exists(args.json):
        try:
            with open(args.json, "r", encoding="utf-8") as file:
                loaded = json.load(file)
            if isinstance(loaded, list):
                all_results = loaded
        except (json.JSONDecodeError, OSError):
            all_results = []

    if any(item.get("url") == legacy["url"] for item in all_results):
        LOGGER.info("Данные об этой странице уже есть в %s", args.json)
        return 0

    all_results.append(legacy)
    with open(args.json, "w", encoding="utf-8") as file:
        json.dump(all_results, file, ensure_ascii=False, indent=2)
    LOGGER.info("Данные добавлены в %s", args.json)

    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Скрапер картинок и метаданных со страниц youloveit.com",
    )
    parser.add_argument(
        "url",
        nargs="?",
        default=None,
        help="URL статьи (например, https://www.youloveit.com/dolls/...)",
    )
    parser.add_argument(
        "--search",
        default=None,
        help="поисковый запрос по youloveit.com: выводит JSON со списком кандидатов "
        "(url, title, image); взаимно исключает URL статьи",
    )
    parser.add_argument(
        "--search-limit",
        type=int,
        default=10,
        help="сколько кандидатов вернуть в режиме --search (по умолчанию 10)",
    )
    parser.add_argument(
        "--stdout-json",
        action="store_true",
        help="вывести один JSON в stdout, ничего не скачивать и не писать на диск",
    )
    parser.add_argument(
        "--outdir",
        default="youloveit_pics",
        help="базовая папка для картинок в ручном режиме",
    )
    parser.add_argument(
        "--json",
        default="youloveit_data.json",
        help="файл метаданных в ручном режиме",
    )

    args = parser.parse_args(argv)
    _configure_logging()

    if args.search is not None:
        sys.stdout.reconfigure(encoding="utf-8", newline="\n")
        return _run_search(args.search, max(1, min(args.search_limit, 25)))

    if not args.url:
        parser.error("укажите URL статьи или --search QUERY")

    if args.stdout_json:
        sys.stdout.reconfigure(encoding="utf-8", newline="\n")
        return _run_stdout_json(args.url)

    return _run_legacy(args)


if __name__ == "__main__":
    raise SystemExit(main())
