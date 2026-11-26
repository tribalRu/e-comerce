# Промпт для запуска разработки Этапа 8

> Историческая редакция промпта (оставлена как есть). Реализация Этапа 8
> сознательно отклонилась от него: вместо PostgreSQL и Testcontainers —
> SQLite (две БД: сайт и importer) и настоящий Redis 8 в WSL2; вместо MSW —
> собственные mock-серверы и фейковый сайт/импортер на 127.0.0.1; вместо
> Docker Compose — dev-окружение без контейнеров. Фактическая архитектура
> тестов и достигнутые цифры покрытия — в `docs/steps/stage-8-testing.md`.

## Контекст

Ты — Senior Backend Developer, специализирующийся на e-commerce каталогах и интеграциях с внешними API. Твоя задача — реализовать Этап 8 (Тестирование и ошибки) проекта импорта товаров в каталог.

Проект: Next.js App Router + TypeScript, PostgreSQL + Prisma, Redis + BullMQ, MinIO. Этапы 1–7 уже реализованы: инфраструктура, модели данных, API импорта, воркер, адаптеры скраперов, image pipeline, админка.

## Задача

Реализовать Этап 8 полностью, согласно документу `output/stage-8-testing.md`.

## Что нужно создать

1. Настроить Vitest.
2. Создать фикстуры `tests/fixtures/` (amazon, walmart, target, mattel, youloveit).
3. Создать unit-тесты валидации `tests/unit/validation/import.test.ts`.
4. Создать unit-тесты определения источника `tests/unit/sources/index.test.ts`.
5. Создать unit-тесты адаптеров `tests/unit/scrapers/*.test.ts`.
6. Создать unit-тесты image pipeline `tests/unit/images/*.test.ts`.
7. Создать unit-тесты API `tests/unit/api/imports.test.ts`.
8. Создать integration-тесты `tests/integration/*.test.ts`.
9. Настроить coverage.

## Требования

- Vitest как test runner.
- MSW для мокирования HTTP-запросов к Crawlbase и Firecrawl.
- Testcontainers для PostgreSQL и Redis в integration-тестах.
- Фикстуры — JSON-файлы с примерами ответов провайдеров.
- Coverage-цели: валидация и источники 100%, адаптеры и image pipeline 90%+, API 90%+, воркер 80%+.
- Все edge cases покрыты: невалидный URL, таймаут, 429, 5xx, дубликаты, ошибки изображений.

## Критерии готовности

- Все unit-тесты проходят.
- Все integration-тесты проходят.
- Coverage соответствует минимальным целям.
- Все edge cases покрыты.
- Ошибки логируются и не ломают весь импорт.
- Повторные импорты идемпотентны.

## Что НЕ делать

- Не реализовывать новый функционал — только тесты.
- Не менять архитектуру.

## Порядок работы

1. Прочитать `output/stage-8-testing.md` полностью.
2. Настроить Vitest.
3. Создать фикстуры.
4. Написать unit-тесты по слоям.
5. Написать integration-тесты.
6. Настроить coverage.
7. Запустить все тесты.
