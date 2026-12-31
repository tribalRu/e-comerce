"""Мини-бенч распознавания на своих фразах (доменный набор для голосового поиска).

    .venv/bin/python tools/voice_bench.py eval/               # все аудио из каталога
    .venv/bin/python tools/voice_bench.py eval/ --lang en
    .venv/bin/python tools/voice_bench.py eval/ --url http://127.0.0.1:3004/transcribe

Аудио — любые форматы, которые декодирует сайдкар (wav, webm/opus, ogg, mp4/m4a).
Эталон (необязательно): рядом с аудио файл с тем же именем и расширением .txt —
текст, который должна распознать модель. Считает WER по словам (нормализация:
нижний регистр, ё→е, без пунктуации) и медианную латентность.

Перед замером соберите доменные фразы (кукла барби, монстер хай 30 см,
дефа люси коллекционная…), запишите их на телефон и положите рядом .txt.
Сравнивайте `VOICE_BEAM` и список `context-phrases.txt` до/после.

Зависимости — только стандартная библиотека Python 3.
"""

from __future__ import annotations

import argparse
import json
import re
import statistics
import sys
import time
import urllib.request
import uuid
from pathlib import Path

AUDIO_EXTENSIONS = {".wav", ".webm", ".ogg", ".opus", ".mp3", ".m4a", ".mp4", ".flac"}
DEFAULT_URL = "http://127.0.0.1:3004/transcribe"
PUNCT = re.compile(r"[^\w\s]|_", re.UNICODE)


def normalize(text: str) -> list[str]:
    text = text.lower().replace("ё", "е")
    text = PUNCT.sub(" ", text)
    return re.sub(r"\s+", " ", text).strip().split()


def word_error_rate(reference: str, hypothesis: str) -> float:
    ref, hyp = normalize(reference), normalize(hypothesis)
    if not ref:
        return 0.0 if not hyp else 1.0
    previous = list(range(len(hyp) + 1))
    for i in range(1, len(ref) + 1):
        current = [i] + [0] * len(hyp)
        for j in range(1, len(hyp) + 1):
            cost = 0 if ref[i - 1] == hyp[j - 1] else 1
            current[j] = min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + cost)
        previous = current
    return previous[len(hyp)] / len(ref)


def transcribe(url: str, path: Path, language: str | None = None) -> tuple[str, float]:
    boundary = uuid.uuid4().hex
    parts: list[bytes] = [
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="audio"; filename="{path.name}"\r\n'
        "Content-Type: application/octet-stream\r\n\r\n".encode(),
        path.read_bytes(),
        b"\r\n",
    ]
    if language:
        parts += [
            f"--{boundary}\r\n"
            'Content-Disposition: form-data; name="language"\r\n\r\n'
            f"{language}\r\n".encode(),
        ]
    parts.append(f"--{boundary}--\r\n".encode())
    request = urllib.request.Request(
        url,
        data=b"".join(parts),
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
    )
    started = time.perf_counter()
    with urllib.request.urlopen(request, timeout=120) as response:
        payload = json.load(response)
    elapsed_ms = (time.perf_counter() - started) * 1000
    if "error" in payload:
        raise RuntimeError(payload["error"].get("message", "ошибка распознавания"))
    return str(payload.get("text", "")), elapsed_ms


def main() -> int:
    parser = argparse.ArgumentParser(description="Мини-бенч голосового распознавания")
    parser.add_argument("paths", nargs="+", help="каталоги или аудиофайлы")
    parser.add_argument("--url", default=DEFAULT_URL, help=f"эндпоинт сайдкара (по умолчанию {DEFAULT_URL})")
    parser.add_argument("--lang", default=None, help="код языка (по умолчанию — VOICE_LANGUAGE сайдкара)")
    args = parser.parse_args()

    files: list[Path] = []
    for raw in args.paths:
        target = Path(raw)
        if target.is_dir():
            files += sorted(
                path
                for path in target.rglob("*")
                if path.is_file() and path.suffix.lower() in AUDIO_EXTENSIONS
            )
        elif target.is_file():
            files.append(target)
        else:
            print(f"Не найдено: {target}", file=sys.stderr)
    if not files:
        print("Аудиофайлы не найдены", file=sys.stderr)
        return 2

    latencies: list[float] = []
    errors: list[float] = []
    rows: list[tuple[Path, str, str | None, float]] = []

    for path in files:
        reference_file = path.with_suffix(".txt")
        reference = (
            reference_file.read_text(encoding="utf-8").strip()
            if reference_file.is_file()
            else None
        )
        text, elapsed_ms = transcribe(args.url, path, args.lang)
        latencies.append(elapsed_ms)
        wer = word_error_rate(reference, text) if reference else None
        if wer is not None:
            errors.append(wer)
        rows.append((path, text, reference, elapsed_ms))
        print(f"{path.name:40s} {elapsed_ms:7.0f} ms  {text}")
        if reference is not None:
            print(f"{'':40s}          эталон: {reference} (WER {wer * 100:.0f}%)")

    print("\n---")
    print(
        f"Файлов: {len(files)}   латентность: медиана {statistics.median(latencies):.0f} мс, "
        f"макс {max(latencies):.0f} мс"
    )
    if errors:
        print(f"WER по словам: средний {100 * statistics.mean(errors):.1f}% (файлов с эталоном: {len(errors)})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
