# Этап 6. Image Pipeline

## 1. Цель этапа

Создать модуль обработки изображений в `mini-services/importer/src/lib/images/`.

## 2. Файлы

```text
mini-services/importer/src/lib/images/
├── index.ts
├── downloader.ts
├── hash.ts
├── converter.ts
└── dedupe.ts
```

## 3. Алгоритм

1. Скачать (User-Agent, Referer, timeout 30s, лимит 10MB, Content-Type image/*).
2. sha256 от исходного содержимого.
3. Проверить дубликат в `ProductImage` по URL/sha256.
4. Конвертировать в WebP (sharp, качество 80).
5. Сохранить через `Storage`.
6. Создать запись в `ProductImage` (с `sortOrder`, `isMain`).

## 4. Хранение

- WebP, качество 80.
- `{sha256}.webp`.
- `LocalDiskStorage`: `public/images/uploads/`.
- `S3Storage`: MinIO bucket.

## 5. Интеграция

`processImages()` вызывается после создания `Product` в `processor.ts`.

## 6. Ошибки

Некритичные: логируются, не ломают импорт.

## 7. Порядок реализации

1. Создать `hash.ts`, `downloader.ts`, `dedupe.ts`, `converter.ts`.
2. Создать `index.ts`.
3. Интегрировать в `processor.ts`.
4. Проверить.

## 8. Критерии готовности

- Изображения скачиваются.
- sha256 корректен.
- Дубликаты не создают новых записей.
- WebP конвертация.
- Сохранение как `ProductImage`.
- Первое изображение — `isMain: true`.
- Ошибка не ломает импорт.
