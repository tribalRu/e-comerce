# Этап 3. API импорта

## 1. Цель этапа

Создать `POST /api/imports` и `GET /api/imports/[id]` в `mini-services/importer/src/app/api/imports/`.

## 2. Файлы

```text
mini-services/importer/src/
├── app/api/imports/
│   ├── route.ts
│   └── [id]/route.ts
├── lib/
│   ├── validation/import.ts
│   ├── sources/index.ts
│   └── api/errors.ts
└── types/import.ts
```

## 3. POST /api/imports

- Принимает 1–5 URL.
- Валидация через zod.
- `detectSource(url)` определяет источник.
- Создаёт `Import` и `ImportItem`.
- Проверяет существующий `Product` по `sourceUrl`.
- Добавляет задачу в BullMQ с `jobId = import:{importId}`.
- Возвращает 201.

## 4. GET /api/imports/[id]

- Возвращает статус импорта и каждого `ImportItem`.
- 404 если не найден.

## 5. detectSource(url)

- `amazon.com` → `amazon`
- `walmart.com` → `walmart`
- `target.com` → `target`
- `mattel.com` → `mattel`
- `youloveit.com` → `youloveit`
- Неизвестный → `UnsupportedSourceError`

## 6. Ошибки

- 400: невалидный URL, дубликат, неизвестный домен.
- 404: несуществующий importId.
- 500: БД/очередь.

## 7. Порядок реализации

1. Создать `validation/import.ts`.
2. Создать `sources/index.ts`.
3. Создать `api/errors.ts`.
4. Создать `types/import.ts`.
5. Создать `route.ts` и `[id]/route.ts`.
6. Проверить через curl.

## 8. Критерии готовности

- POST с 1–5 URL → 201.
- 6+ URL, невалидный, дубликат, неизвестный домен → 400.
- GET с существующим id → 200.
- Несуществующий id → 404.
- Задача в BullMQ.
