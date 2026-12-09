"""Загрузка страницы с имперсонацией браузера (curl_cffi).

Нужна сайтам, которые отдают challenge на обычный fetch по TLS-отпечатку
(например, defalucy.com). Использует тот же venv, что и YouLoveIt-сайдкар.

Запуск: python fetch_page.py <url>
Вывод: JSON {"ok": true, "html": "..."} или {"ok": false, "error": {...}}.
"""

import json
import sys

from curl_cffi import requests


def main() -> int:
    if len(sys.argv) < 2:
        print(json.dumps({"ok": False, "error": {"kind": "invalid", "message": "URL не передан"}}))
        return 0

    url = sys.argv[1]
    try:
        response = requests.get(url, impersonate="chrome", timeout=40)
    except Exception as exc:  # сеть/таймаут - повторяемая ошибка
        print(json.dumps({"ok": False, "error": {"kind": "network", "message": str(exc)[:200]}}))
        return 0

    if response.status_code >= 400:
        print(
            json.dumps(
                {
                    "ok": False,
                    "error": {"kind": "upstream", "message": f"HTTP {response.status_code}"},
                }
            )
        )
        return 0

    print(json.dumps({"ok": True, "html": response.text}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
