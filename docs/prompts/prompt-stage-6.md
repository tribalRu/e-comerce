# Промпт для запуска разработки Этапа 6

## Контекст

Ты — Senior Backend Developer, специализирующийся на e-commerce каталогах и интеграциях с внешними API. Твоя задача — реализовать Этап 6 (Image Pipeline) проекта импорта товаров в каталог.

Проект: Next.js App Router + TypeScript, PostgreSQL + Prisma, Redis + BullMQ, MinIO. Этапы 1–5 уже реализованы: инфраструктура, модели данных, API импорта, воркер, адаптеры скраперов.

## Задача

Реализовать Этап 6 полностью, согласно документу `output/stage-6-image-pipeline.md`.

## Что нужно создать

1. Создать `src/lib/images/hash.ts` — вычисление sha256.
2. Создать `src/lib/images/downloader.ts` — скачивание изображений.
3. Создать `src/lib/images/dedupe.ts` — проверка дубликатов по sha256.
4. Создать `src/lib/images/converter.ts` — конвертация в WebP через sharp.
5. Обновить `src/lib/storage.ts` — если требуется.
6. Создать `src/lib/images/index.ts` — главный модуль `processImages()`.
7. Интегрировать `processImages()` в `src/worker/processor.ts`.

## Требования

- Формат хранения: WebP, качество 80.
- Имя файла: `{sha256}.webp`.
- Bucket: `catalog-images`.
- Первое изображение — `isPrimary: true`.
- Downloader: `User-Agent`, `Referer` по источнику, таймаут 30 сек, лимит 10 MB, проверка `Content-Type: image/*`.
- sha256 вычисляется от исходного содержимого (до конвертации).
- Дедупликация по `sha256` до конвертации.
- Все ошибки изображений некритичные: логируются, но не ломают импорт товара.
- Ошибка image pipeline не отменяет создание `Item`.

## Критерии готовности

- Изображения скачиваются по URL.
- sha256 вычисляется корректно.
- Дубликаты по sha256 не создают новых записей.
- Файлы конвертируются в WebP.
- Файлы сохраняются в MinIO bucket `catalog-images`.
- В таблице `Image` создаются корректные записи.
- Первое изображение помечается как `isPrimary: true`.
- Ошибка одного изображения не ломает весь импорт.

## Что НЕ делать

- Не создавать админку — это Этап 7.
- Не писать тесты — это Этап 8.

## Порядок работы

1. Прочитать `output/stage-6-image-pipeline.md` полностью.
2. Создать `src/lib/images/hash.ts`.
3. Создать `src/lib/images/downloader.ts`.
4. Создать `src/lib/images/dedupe.ts`.
5. Создать `src/lib/images/converter.ts`.
6. Создать `src/lib/images/index.ts`.
7. Интегрировать в `src/worker/processor.ts`.
8. Проверить на реальном изображении.
