"""Предзагрузка модели faster-whisper в каталог VOICE_MODEL_DIR.

Сервис стартует с VOICE_LOCAL_FILES_ONLY=1 и в сеть за моделью не ходит,
поэтому модель скачивается заранее этим скриптом (один раз при установке):

    .venv/bin/python download_model.py --model small --dir models

Если модели ещё нет в каталоге, запускайте сервис с VOICE_LOCAL_FILES_ONLY=0
(только для разработки) — он скачает её при старте сам.
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path


def main() -> int:
    parser = argparse.ArgumentParser(description="Скачать модель faster-whisper в локальный каталог")
    parser.add_argument(
        "--model",
        default=os.environ.get("VOICE_MODEL", "small"),
        help="имя модели faster-whisper (по умолчанию small) или путь к готовому каталогу",
    )
    parser.add_argument(
        "--dir",
        default=os.environ.get("VOICE_MODEL_DIR", "models"),
        help="каталог для загруженных моделей (по умолчанию models рядом со скриптом)",
    )
    args = parser.parse_args()

    model_dir = Path(args.dir).expanduser()
    if not model_dir.is_absolute():
        model_dir = Path(__file__).resolve().parent / model_dir
    model_dir.mkdir(parents=True, exist_ok=True)

    from faster_whisper import WhisperModel

    print(f"Загружаю модель «{args.model}» в {model_dir} ...")
    WhisperModel(
        args.model,
        device="cpu",
        compute_type="int8",
        download_root=str(model_dir),
        local_files_only=False,
    )
    print("Готово.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
