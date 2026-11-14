# Этап 8. Тестирование

## 1. Цель этапа

Покрыть тестами в `mini-services/importer/tests/`.

## 2. Стек

- Vitest.
- MSW для мокирования HTTP.
- Testcontainers для Redis (SQLite — файловая БД, можно использовать временную).

## 3. Структура

```text
mini-services/importer/tests/
├── unit/
│   ├── validation/
│   ├── sources/
│   ├── scrapers/
│   ├── images/
│   └── api/
├── integration/
└── fixtures/
```

## 4. Unit-тесты

- Валидация: 1–5 URL, дубликаты, неизвестный домен.
- Источники: amazon, walmart, target, mattel, youloveit.
- Адаптеры: успех, 429, 5xx, невалидный JSON, `originalPrice`/`originalCurrency`.
- Image pipeline: hash, downloader, converter, dedupe.
- API: POST/GET imports.

## 5. Integration-тесты

- Полный цикл: URL → API → очередь → воркер → БД.
- Проверка `originalPrice`/`originalCurrency` заполняются, `price` остаётся null.
- Повторный импорт не создаёт дубль.
- Публикация требует `price`.
- Refresh обновляет данные, не трогает `price`.

## 6. Фикстуры

JSON-файлы в `tests/fixtures/`.

## 7. Coverage

- Валидация и источники: 100%.
- Адаптеры и image pipeline: 90%+.
- API: 90%+.
- Воркер: 80%+.

## 8. Порядок реализации

1. Настроить Vitest.
2. Создать фикстуры.
3. Unit-тесты.
4. Integration-тесты.
5. Coverage.
6. Запустить.

## 9. Критерии готовности

- Все тесты проходят.
- Coverage соответствует целям.
- `originalPrice`/`originalCurrency` заполняются, `price` — null.
- Публикация требует `price`.
- Refresh не трогает `price`.
