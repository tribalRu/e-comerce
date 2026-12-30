"""Фикстуры pytest для сервиса voice-to-text.

Тесты лежат в services/voice-to-text/tests и запускаются из корня монорепо
(scripts/python-tests.mjs): добавляем каталог сервиса в sys.path, чтобы
импортировать voice_service.
"""

import sys
from pathlib import Path

SERVICE_DIR = Path(__file__).resolve().parents[1]
if str(SERVICE_DIR) not in sys.path:
    sys.path.insert(0, str(SERVICE_DIR))
