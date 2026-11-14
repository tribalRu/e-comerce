# Промпт для запуска разработки Этапа 7

## Контекст

Ты — Senior Backend Developer, специализирующийся на e-commerce каталогах и интеграциях с внешними API. Твоя задача — реализовать Этап 7 (Админка) проекта импорта товаров в каталог.

Проект: Next.js App Router + TypeScript, PostgreSQL + Prisma, Redis + BullMQ, MinIO. Этапы 1–6 уже реализованы: инфраструктура, модели данных, API импорта, воркер, адаптеры скраперов, image pipeline.

## Задача

Реализовать Этап 7 полностью, согласно документу `output/stage-7-admin.md`.

## Что нужно создать

1. Создать layout админки `src/app/admin/layout.tsx`.
2. Создать дашборд `src/app/admin/page.tsx`.
3. Создать `src/components/ImportForm.tsx`.
4. Создать `src/app/admin/imports/page.tsx`.
5. Создать `src/app/admin/imports/[id]/page.tsx` с polling.
6. Создать `src/app/admin/items/page.tsx`.
7. Создать `src/components/ItemForm.tsx` и `ImageGallery.tsx`.
8. Создать `src/app/admin/items/[id]/page.tsx`.
9. Создать `src/components/PublishButton.tsx` и endpoint `POST /api/items/[id]/publish`.
10. Создать `src/components/RefreshButton.tsx` и endpoint `POST /api/items/[id]/refresh`.
11. Создать `PATCH /api/items/[id]` для сохранения черновика.

## Требования

- Форма импорта: textarea до 5 URL, клиентская валидация через zod, редирект на детали после отправки.
- Список импортов: таблица с сортировкой, пагинацией, цветными badge по статусу.
- Детали импорта: polling каждые 3 секунды, остановка при финальном статусе.
- Список товаров: фильтры по статусу и источнику, поиск по названию.
- Редактирование черновика: все поля `Item`, галерея изображений с выбором primary.
- Публикация: `POST /api/items/[id]/publish`, confirm dialog.
- Refresh: `POST /api/items/[id]/refresh`, повторный скрапинг без создания нового `Item`.
- Сохранение черновика: `PATCH /api/items/[id]`.
- Стилизация: Tailwind CSS, адаптивность.

## Критерии готовности

- Форма принимает до 5 URL и отправляет на API.
- После отправки происходит редирект на детали импорта.
- Статус импорта обновляется в реальном времени (polling).
- Черновик открывается на редактирование.
- Публикация меняет статус на `published`.
- Кнопка «Обновить данные» запускает refresh.
- UI адаптивен.

## Что НЕ делать

- Не реализовывать скрапинг (уже есть в Этапе 5).
- Не реализовывать image pipeline (уже есть в Этапе 6).
- Не писать тесты — это Этап 8.

## Порядок работы

1. Прочитать `output/stage-7-admin.md` полностью.
2. Создать layout и дашборд.
3. Создать `ImportForm.tsx`.
4. Создать страницы импортов.
5. Создать страницы товаров.
6. Создать `ItemForm.tsx`, `ImageGallery.tsx`, `PublishButton.tsx`, `RefreshButton.tsx`.
7. Создать endpoints `PATCH /api/items/[id]`, `POST /api/items/[id]/publish`, `POST /api/items/[id]/refresh`.
8. Проверить полный цикл: импорт → статус → черновик → публикация.
