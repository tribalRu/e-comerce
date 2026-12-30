"""Загрузка моделей tinyasr (HuggingFace) в локальный каталог models/.

    .venv/bin/python download_models.py                 # en-ru-uk.tzf + silero_vad.onnx
    .venv/bin/python download_models.py --models en-ru-uk,pl-cs-sk

Файлы скачиваются с закреплённой ревизии репозитория TelegramMessenger/TinyASR,
распаковываются из gzip и кладутся как models/<имя>.tzf и models/silero_vad.onnx.
Список моделей и их языки: https://github.com/dkaraush/tinyasr (README).
"""

from __future__ import annotations

import argparse
import gzip
import os
import sys
import urllib.request
from pathlib import Path

HF_REVISION = "0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239"
HF_BASE = f"https://huggingface.co/TelegramMessenger/TinyASR/resolve/{HF_REVISION}/models/"
DEFAULT_MODELS = "en-ru-uk"


def fetch_gz(name: str, target: Path) -> None:
    url = HF_BASE + name
    print(f"Скачиваю {url} ...")
    with urllib.request.urlopen(url, timeout=300) as response:
        compressed = response.read()
    data = gzip.decompress(compressed)
    target.write_bytes(data)
    print(f"  -> {target} ({len(data) / (1024 * 1024):.1f} МБ)")


def main() -> int:
    parser = argparse.ArgumentParser(description="Скачать модели tinyasr и Silero VAD")
    parser.add_argument(
        "--models",
        default=os.environ.get("VOICE_MODELS", DEFAULT_MODELS),
        help="имена моделей через запятую (en-ru-uk, pl-cs-sk, ...); путь с «/» не скачивается",
    )
    parser.add_argument(
        "--dir",
        default="models",
        help="каталог для файлов модели (по умолчанию models рядом со скриптом)",
    )
    parser.add_argument("--skip-vad", action="store_true", help="не скачивать Silero VAD")
    args = parser.parse_args()

    target_dir = Path(args.dir).expanduser()
    if not target_dir.is_absolute():
        target_dir = Path(__file__).resolve().parent / target_dir
    target_dir.mkdir(parents=True, exist_ok=True)

    names = [
        item.strip().removesuffix(".tzf").removesuffix(".gz")
        for item in args.models.split(",")
        if item.strip()
    ]
    for name in names:
        if "/" in name or "\\" in name:
            continue  # явный путь к своему файлу — скачивать нечего
        target = target_dir / f"{name}.tzf"
        if target.is_file():
            print(f"Уже есть: {target}")
            continue
        fetch_gz(f"{name}.tzf.gz", target)

    if not args.skip_vad:
        vad = target_dir / "silero_vad.onnx"
        if vad.is_file():
            print(f"Уже есть: {vad}")
        else:
            fetch_gz("silero_vad.onnx.gz", vad)
    return 0


if __name__ == "__main__":
    sys.exit(main())
