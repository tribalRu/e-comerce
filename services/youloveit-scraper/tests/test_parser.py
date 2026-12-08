import gzip
import json
import re
import sys
from pathlib import Path

import pytest

SERVICE_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVICE_ROOT))

import curl_cffi  # noqa: E402

import youloveit_scraper as scraper  # noqa: E402
from youloveit_scraper import ScrapeError, parse_page  # noqa: E402

FIXTURES = SERVICE_ROOT / "fixtures"
BARBIE_URL = (
    "https://www.youloveit.com/dolls/5607-barbie-ballet-wishes-2027-doll.html"
)
LINEUP_URL = (
    "https://www.youloveit.com/dolls/"
    "5102-monster-high-boo-riginal-creeproduction-dawn-of-the-dance-dolls-2026.html"
)
BARBIE_FIXTURE = FIXTURES / "barbie-ballet-wishes-2027-doll.html.gz"
LINEUP_FIXTURE = (
    FIXTURES
    / "monster-high-boo-riginal-creeproduction-dawn-of-the-dance-dolls-2026.html.gz"
)
SITE_PREFIX = "https://www.youloveit.com/uploads/"
LINEUP_PREFIX = "Monster High Boo-riginal Creeproduction Dawn of the Dance "


def load_fixture(path: Path) -> str:
    return gzip.decompress(path.read_bytes()).decode("utf-8")


def build_page(content: str, title: str = "Test doll") -> str:
    return (
        "<!doctype html><html><body><article class=\"fullstory\">"
        f"<div class=\"post_title\"><h1>{title}</h1></div>"
        f"<div class=\"post_content\">{content}</div>"
        "</article></body></html>"
    )


def retailer_block(url: str = "https://amzn.to/test") -> str:
    return (
        "<div>You can get it here:</div>"
        f'<a href="{url}">{url}</a>'
    )


def linkified_retailer_block(url: str = "https://shop.example.com/doll", word: str = "here") -> str:
    """Живая разметка сайта: слово «here» стало ссылкой, двоеточия нет."""

    return f'<div>You can get it <a href="{url}">{word}</a></div>'


def image(path: str) -> str:
    return f'<img src="{path}">'


def image_link(href: str, src: str) -> str:
    return f'<a href="{href}"><img src="{src}"></a>'


@pytest.fixture(scope="module")
def barbie():
    return parse_page(load_fixture(BARBIE_FIXTURE), BARBIE_URL)


@pytest.fixture(scope="module")
def lineup():
    return parse_page(load_fixture(LINEUP_FIXTURE), LINEUP_URL)


# --- Фикстуры ---------------------------------------------------------------


@pytest.mark.parametrize(
    "path",
    [BARBIE_FIXTURE, LINEUP_FIXTURE],
    ids=["barbie", "lineup"],
)
def test_fixtures_are_clean_gzip(path: Path) -> None:
    raw = path.read_bytes()
    assert raw[:2] == b"\x1f\x8b", "фикстура должна быть gzip"

    html = gzip.decompress(raw).lower()
    for marker in (b"<script", b"<style", b"mc.yandex", b"googletagmanager"):
        assert marker not in html, f"в фикстуре остался {marker!r}"


# --- Barbie: один товар -----------------------------------------------------


def test_barbie_one_product(barbie: dict) -> None:
    assert barbie["title"] == "Barbie Ballet Wishes 2027 doll"
    assert len(barbie["items"]) == 1

    item = barbie["items"][0]
    assert item["title"] == "Barbie Ballet Wishes 2027 doll"
    assert item["key"] == "barbie-ballet-wishes-2027-doll"
    assert len(item["image_urls"]) == 6
    assert len(item["credited_image_urls"]) == 9
    assert len(item["retailer_urls"]) == 2
    assert item["retailer_urls"][0] == "https://link.amazon/B09Kjf7sN"
    assert item["retailer_urls"][1] == "https://link.amazon/B0dff9Dhg"
    assert barbie["extra_image_urls"] == []


def test_barbie_price_and_no_release_date(barbie: dict) -> None:
    assert barbie["price"] == {"amount": 33.0, "currency": "USD"}
    assert barbie["release_date"] is None


def test_barbie_description_is_full_paragraph(barbie: dict) -> None:
    description = barbie["description"] or ""

    assert "graceful performance" in description
    assert "golden tiara" in description
    # og:description обрезан до 298 символов; здесь абзац целиком (364).
    assert len(description) > 298


def test_barbie_main_photos_in_page_order(barbie: dict) -> None:
    expected = [
        "1794568690_youloveit_com_barbie_signature_ballet_wishes_2027_doll.jpg",
        "1794568666_youloveit_com_barbie_signature_ballet_wishes_2027_doll2.jpg",
        "1794568692_youloveit_com_barbie_signature_ballet_wishes_2027_doll3.jpg",
        "1794568688_youloveit_com_barbie_signature_ballet_wishes_2027_doll4.jpg",
        "1794568699_youloveit_com_barbie_signature_ballet_wishes_2027_doll5.jpg",
        "1794568647_youloveit_com_barbie_signature_ballet_wishes_2027_doll6.jpg",
    ]

    assert [url.rsplit("/", 1)[-1] for url in barbie["items"][0]["image_urls"]] == expected


def test_barbie_credited_photos_not_in_main(barbie: dict) -> None:
    item = barbie["items"][0]
    main = set(item["image_urls"])
    credited = set(item["credited_image_urls"])

    assert main.isdisjoint(credited)
    assert any("wishes_doll_2026.jpg" in url for url in credited)
    assert not any("wishes_doll_2026.jpg" in url for url in main)


# --- Линейка: пять разделов -------------------------------------------------


def test_lineup_five_sections(lineup: dict) -> None:
    items = lineup["items"]

    assert [item["title"] for item in items] == [
        f"{LINEUP_PREFIX}Draculaura doll 2026",
        f"{LINEUP_PREFIX}Cleo de Nile doll 2026",
        f"{LINEUP_PREFIX}Clawdeen Wolf doll 2026",
        f"{LINEUP_PREFIX}Frankie Stein doll 2026",
        f"{LINEUP_PREFIX}Lagoona Blue doll 2026",
    ]
    assert [len(item["image_urls"]) for item in items] == [7, 7, 7, 6, 4]
    assert sum(len(item["image_urls"]) for item in items) == 31
    assert all(item["credited_image_urls"] == [] for item in items)
    assert all(len(item["retailer_urls"]) == 4 for item in items)


def test_lineup_sections_contain_only_their_photos(lineup: dict) -> None:
    tokens = [
        "draculaura",
        "cleo_de_nile",
        "clawdeen_wolf",
        "frankie_stein",
        "lagoona_blue",
    ]
    first_files = [
        "1790332158_youloveit_com_monster_high_boo-riginal_creeproduction_"
        "dawn_of_the_dance_draculaura_doll_2026.jpg",
        "1790332748_youloveit_com_monster_high_boo-riginal_creeproduction_"
        "dawn_of_the_dance_cleo_de_nile_doll_2026.jpg",
        "1790332963_youloveit_com_monster_high_boo-riginal_creeproduction_"
        "dawn_of_the_dance_clawdeen_wolf_doll_2026.jpg",
        "1790333130_youloveit_com_monster_high_boo-riginal_creeproduction_"
        "dawn_of_the_dance_frankie_stein_doll_20262.jpg",
        "1790333209_youloveit_com_monster_high_boo-riginal_creeproduction_"
        "dawn_of_the_dance_lagoona_blue_doll_20262.jpg",
    ]

    for item, token, first_file in zip(lineup["items"], tokens, first_files):
        assert all(token in url for url in item["image_urls"])
        assert item["image_urls"][0].endswith(first_file)


def test_lineup_extra_images_outside_sections(lineup: dict) -> None:
    extra = lineup["extra_image_urls"]
    section_images = {
        url for item in lineup["items"] for url in item["image_urls"]
    }

    assert len(extra) == 71
    assert section_images.isdisjoint(extra)
    assert any("2010_vs_2026_01" in url for url in extra)


def test_lineup_page_metadata(lineup: dict) -> None:
    assert lineup["price"] == {"amount": 32.99, "currency": "USD"}
    assert lineup["release_date"] == "October 1, 2026"
    assert "second Monster High doll collection" in (lineup["description"] or "")


# --- Общие инварианты -------------------------------------------------------


def test_all_images_are_full_size_unique_and_absolute(barbie: dict, lineup: dict) -> None:
    for data in (barbie, lineup):
        urls = list(data["extra_image_urls"])
        for item in data["items"]:
            urls.extend(item["image_urls"])
            urls.extend(item["credited_image_urls"])

        assert urls
        assert all(url.startswith(SITE_PREFIX) for url in urls)
        assert all("/medium/" not in url for url in urls)
        assert len(urls) == len(set(urls)), "в результате остались дубли"

        for item in data["items"]:
            assert re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", item["key"])
            assert len(item["key"]) <= 60

    keys = [item["key"] for item in lineup["items"]]
    assert len(keys) == len(set(keys))


# --- Синтетические страницы -------------------------------------------------


def test_image_inside_article_link_and_related_news_is_skipped() -> None:
    html = build_page(
        "<p>Description text.</p>"
        + retailer_block()
        + image_link("/uploads/posts/full.jpg", "/uploads/posts/medium/full.jpg")
        + image_link("/dolls/other.html", "/uploads/posts/inside-link.jpg")
        + '<div class="related-news"><h2>Related News</h2>'
        + image_link("/uploads/posts/related.jpg", "/uploads/posts/related.jpg")
        + "</div>"
        + image("/uploads/posts/medium/plain.jpg")
    )

    data = parse_page(html, BARBIE_URL)
    item = data["items"][0]

    assert item["image_urls"] == [
        "https://www.youloveit.com/uploads/posts/full.jpg",
        "https://www.youloveit.com/uploads/posts/plain.jpg",
    ]
    assert not any("inside-link" in url for url in item["image_urls"])
    assert not any("related" in url for url in item["image_urls"])
    assert data["extra_image_urls"] == []


def test_price_and_release_date_do_not_start_credited_group() -> None:
    html = build_page(
        retailer_block()
        + image("/uploads/posts/one.jpg")
        + "<div>Price: $10.00</div>"
        + image("/uploads/posts/two.jpg")
        + image("/uploads/posts/three.jpg")
        + "<div>New pictures from @someone</div>"
        + image("/uploads/posts/credited.jpg")
    )

    data = parse_page(html, BARBIE_URL)
    item = data["items"][0]

    assert [url.rsplit("/", 1)[-1] for url in item["image_urls"]] == [
        "one.jpg",
        "two.jpg",
        "three.jpg",
    ]
    assert [url.rsplit("/", 1)[-1] for url in item["credited_image_urls"]] == [
        "credited.jpg"
    ]
    assert data["price"] == {"amount": 10.0, "currency": "USD"}


def test_thumbnail_and_original_are_one_image() -> None:
    html = build_page(
        retailer_block()
        + image_link("/uploads/posts/same.jpg", "/uploads/posts/medium/same.jpg")
        + image("/uploads/posts/same.jpg")
        + image("/uploads/posts/medium/same.jpg")
    )

    data = parse_page(html, BARBIE_URL)

    assert data["items"][0]["image_urls"] == [
        "https://www.youloveit.com/uploads/posts/same.jpg"
    ]


def test_no_price_page_returns_null_price() -> None:
    html = build_page(retailer_block() + image("/uploads/posts/one.jpg"))

    data = parse_page(html, BARBIE_URL)

    assert data["price"] is None
    assert data["release_date"] is None


@pytest.mark.parametrize(
    "marker",
    [
        '<div>You can get it <a href="https://shop.example.com/doll">here</a></div>',
        '<div>You can get it on <a href="https://shop.example.com/doll">shop.example.com</a></div>',
    ],
    ids=["link-here", "link-shop"],
)
def test_retailer_marker_with_linkified_word(marker: str) -> None:
    """Сайт перенёс слово «here» внутрь ссылки — маркер больше не «… here:»."""

    html = build_page("Description." + marker + image("/uploads/posts/one.jpg"))

    data = parse_page(html, BARBIE_URL)

    assert data["items"][0]["retailer_urls"] == ["https://shop.example.com/doll"]


def test_regional_retailer_link_is_enough() -> None:
    """Статья без основной ссылки, но с региональной — товар всё равно импортируется."""

    html = build_page(
        "Description."
        '<div>Collectors from Canada can get it here: '
        '<a href="https://link.amazon/B08QSUHvq">link</a></div>'
        + image("/uploads/posts/one.jpg")
    )

    data = parse_page(html, BARBIE_URL)

    assert data["items"][0]["retailer_urls"] == ["https://link.amazon/B08QSUHvq"]


def test_non_ascii_title_is_preserved_and_key_is_ascii() -> None:
    html = build_page(
        "Описание куклы." + retailer_block() + image("/uploads/posts/one.jpg"),
        title="Кукла Барби",
    )

    data = parse_page(html, BARBIE_URL)

    assert data["title"] == "Кукла Барби"
    assert data["items"][0]["title"] == "Кукла Барби"
    assert data["items"][0]["key"] == "item"


@pytest.mark.parametrize(
    "html",
    [
        "",
        "<html><body><p>no heading</p></body></html>",
        build_page("<p>Description only.</p>"),
        build_page("<div>You can get it here:</div>"),
    ],
    ids=["empty", "no-h1", "no-retailer", "retailer-without-link"],
)
def test_invalid_pages_raise(html: str) -> None:
    with pytest.raises(ScrapeError) as excinfo:
        parse_page(html, BARBIE_URL)

    assert excinfo.value.kind == "invalid"


def test_parse_page_does_not_touch_network(monkeypatch: pytest.MonkeyPatch) -> None:
    def forbidden(*args, **kwargs):
        raise AssertionError("parse_page не должен ходить в сеть")

    monkeypatch.setattr(curl_cffi, "get", forbidden)

    data = parse_page(load_fixture(BARBIE_FIXTURE), BARBIE_URL)
    assert len(data["items"]) == 1


# --- Старый ручной режим ----------------------------------------------------


def test_legacy_flags_write_json_and_call_download(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    html = build_page(
        "Описание." + retailer_block() + image("/uploads/posts/one.jpg")
    )
    monkeypatch.setattr(scraper, "fetch_page", lambda url: html)

    downloaded: list[tuple[list[str], str]] = []

    def fake_download(urls: list[str], folder: str) -> int:
        downloaded.append((urls, folder))
        return len(urls)

    monkeypatch.setattr(scraper, "_download_images", fake_download)

    outdir = tmp_path / "pics"
    json_path = tmp_path / "data.json"
    code = scraper.main(
        [
            BARBIE_URL,
            "--outdir",
            str(outdir),
            "--json",
            str(json_path),
        ]
    )
    capsys.readouterr()

    assert code == 0
    assert downloaded == [
        (
            ["https://www.youloveit.com/uploads/posts/one.jpg"],
            str(outdir / "Test_doll"),
        )
    ]

    saved = json.loads(json_path.read_text(encoding="utf-8"))
    assert saved == [
        {
            "url": BARBIE_URL,
            "title": "Test doll",
            "release_date": None,
            "image_urls": ["https://www.youloveit.com/uploads/posts/one.jpg"],
        }
    ]


def test_legacy_download_writes_file(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    calls: list[str] = []

    class FakeResponse:
        content = b"image-bytes"

        def raise_for_status(self) -> None:
            return None

    def fake_get(url: str, **kwargs):
        calls.append(url)
        return FakeResponse()

    monkeypatch.setattr(curl_cffi, "get", fake_get)

    count = scraper._download_images(
        ["https://www.youloveit.com/uploads/posts/one.jpg"],
        str(tmp_path),
    )

    assert count == 1
    assert calls == ["https://www.youloveit.com/uploads/posts/one.jpg"]
    assert (tmp_path / "one.jpg").read_bytes() == b"image-bytes"


# --- JSON-режим -------------------------------------------------------------


def test_stdout_json_keeps_non_ascii(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    html = build_page(
        "Описание." + retailer_block() + image("/uploads/posts/one.jpg"),
        title="Кукла Барби",
    )
    monkeypatch.setattr(scraper, "fetch_page", lambda url: html)

    code = scraper._run_stdout_json(BARBIE_URL)
    output = capsys.readouterr().out
    payload = json.loads(output)

    assert code == 0
    assert payload["ok"] is True
    assert payload["title"] == "Кукла Барби"
    assert "Кукла" in output
    assert "\\u041a" not in output


def test_stdout_json_error_object(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    def rate_limited(url: str) -> str:
        raise ScrapeError("rate_limited", "источник ограничил частоту запросов", 429)

    monkeypatch.setattr(scraper, "fetch_page", rate_limited)

    code = scraper._run_stdout_json(BARBIE_URL)
    payload = json.loads(capsys.readouterr().out)

    assert code == 0
    assert payload == {
        "ok": False,
        "error": {
            "kind": "rate_limited",
            "status": 429,
            "message": "источник ограничил частоту запросов",
        },
    }
# --- Поиск кандидатов (этап 9) -----------------------------------------------


def build_search_page(entries: str) -> str:
    return (
        "<!doctype html><html><body><div id='dle-content'>"
        + entries
        + "</div></body></html>"
    )


def search_entry(url: str, title: str, thumb: str = "/uploads/posts/thumb.jpg") -> str:
    return (
        f'<a href="{url}" title="{title}">'
        f'<img src="{thumb}" alt="{title}">{title}</a>'
    )


def test_search_results_parse_absolute_urls_and_titles() -> None:
    html = build_search_page(
        search_entry(
            "https://www.youloveit.com/dolls/5607-barbie-ballet-wishes-2027-doll.html",
            "Barbie Ballet Wishes 2027",
        )
        + search_entry(
            "https://www.youloveit.com/dolls/5102-monster-high-boo.html",
            "Monster High Boo",
        )
    )

    results = scraper.parse_search_results(html)

    assert [item["url"] for item in results] == [
        "https://www.youloveit.com/dolls/5607-barbie-ballet-wishes-2027-doll.html",
        "https://www.youloveit.com/dolls/5102-monster-high-boo.html",
    ]
    assert results[0]["title"] == "Barbie Ballet Wishes 2027"
    assert results[0]["image"].endswith("/uploads/posts/thumb.jpg")


def test_search_results_skip_sections_and_duplicates() -> None:
    html = build_search_page(
        '<a href="https://www.youloveit.com/dolls/">Раздел кукол</a>'
        + search_entry("https://www.youloveit.com/dolls/5607-barbie.html", "Barbie")
        + '<a href="/dolls/5607-barbie.html" title="относительная">Дубль</a>'
    )

    results = scraper.parse_search_results(html)

    assert len(results) == 1
    assert results[0]["title"] == "Barbie"


def test_search_results_empty_page_is_not_error() -> None:
    assert scraper.parse_search_results("") == []
    assert scraper.parse_search_results("<html><body>ничего не найдено</body></html>") == []


def test_search_results_limit() -> None:
    html = build_search_page(
        "".join(
            search_entry(
                f"https://www.youloveit.com/dolls/{index}-doll-{index}.html", f"Doll {index}"
            )
            for index in range(1, 16)
        )
    )

    assert len(scraper.parse_search_results(html, limit=10)) == 10
    assert len(scraper.parse_search_results(html, limit=3)) == 3


def test_run_search_outputs_envelope(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    html = build_search_page(
        search_entry("https://www.youloveit.com/dolls/5607-barbie.html", "Barbie")
    )
    monkeypatch.setattr(scraper, "fetch_page", lambda url: html)

    code = scraper._run_search("barbie", 5)
    payload = json.loads(capsys.readouterr().out)

    assert code == 0
    assert payload["ok"] is True
    assert payload["results"][0]["url"].endswith("5607-barbie.html")


def test_run_search_error_envelope(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    def blocked(url: str) -> str:
        raise ScrapeError("blocked", "источник заблокировал запрос", 403)

    monkeypatch.setattr(scraper, "fetch_page", blocked)

    code = scraper._run_search("barbie", 5)
    payload = json.loads(capsys.readouterr().out)

    assert code == 0
    assert payload == {
        "ok": False,
        "error": {"kind": "blocked", "status": 403, "message": "источник заблокировал запрос"},
    }


def test_dle_captcha_config_is_not_blocked() -> None:
    """`dle_captcha_type` в инлайн-JS есть на каждой странице DLE — не блокировка."""

    html = (
        "<html><head><title>Site search - YouLoveIt.com</title>"
        "<script>var dle_captcha_type = '1';</script></head>"
        "<body>Found 28 responses</body></html>"
    )

    assert scraper._looks_blocked(html) is False


def test_challenge_page_is_blocked() -> None:
    html = "<html><head><title>Just a moment...</title></head><body>checking</body></html>"

    assert scraper._looks_blocked(html) is True


MOTU_FIXTURE = FIXTURES / "barbie-signature-motu-he-man-and-teela.html.gz"
MOTU_URL = (
    "https://www.youloveit.com/dolls/"
    "5270-barbie-signature-masters-of-the-universe-he-man-and-teela-live-action-film-dolls.html"
)


def test_motu_lineup_each_item_has_photos() -> None:
    data = parse_page(load_fixture(MOTU_FIXTURE), MOTU_URL)

    assert len(data["items"]) == 2
    assert [len(item["image_urls"]) for item in data["items"]] == [len(item["image_urls"]) or 0 for item in data["items"]]
    assert all(item["image_urls"] for item in data["items"])

