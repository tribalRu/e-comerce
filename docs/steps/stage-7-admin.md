# Этап 7. Админка

## 1. Цель этапа

Создать UI в `mini-services/importer/src/app/admin/`.

## 2. Файлы

```text
mini-services/importer/src/
├── app/admin/
│   ├── layout.tsx
│   ├── page.tsx
│   ├── imports/
│   │   ├── page.tsx
│   │   └── [id]/page.tsx
│   └── items/
│       ├── page.tsx
│       └── [id]/
│           ├── page.tsx
│           └── publish/route.ts
├── components/
│   ├── ImportForm.tsx
│   ├── ItemForm.tsx
│   ├── ImageGallery.tsx
│   ├── PublishButton.tsx
│   └── RefreshButton.tsx
└── app/api/items/[id]/
    ├── route.ts (PATCH)
    └── refresh/route.ts (POST)
```

## 3. Страницы

- `/admin` — дашборд.
- `/admin/imports` — список + форма.
- `/admin/imports/[id]` — детали с polling.
- `/admin/items` — список товаров.
- `/admin/items/[id]` — редактирование черновика.

## 4. Редактирование черновика

- Все поля `Product`.
- **`price` (рубли) — заполняется вручную администратором**.
- `originalPrice`, `originalCurrency` — только для просмотра (read-only).
- Галерея изображений с выбором `isMain`.
- `PATCH /api/items/[id]`.

## 5. Публикация

- `POST /api/items/[id]/publish`.
- Меняет статус на `published`.
- Требует заполненного `price`.

## 6. Refresh

- `POST /api/items/[id]/refresh`.
- Обновляет `originalPrice`, `originalCurrency`, `description`, `brand`, изображения.
- НЕ трогает `price`.

## 7. Стилизация

Tailwind CSS, адаптивность.

## 8. Порядок реализации

1. Layout и дашборд.
2. `ImportForm.tsx`.
3. Страницы импортов.
4. Страницы товаров.
5. Компоненты.
6. Endpoints.
7. Проверить полный цикл.

## 9. Критерии готовности

- Форма принимает до 5 URL.
- Статус обновляется в реальном времени.
- Черновик редактируется, `price` заполняется вручную.
- `originalPrice`/`originalCurrency` — read-only.
- Публикация требует `price`.
- Refresh обновляет данные, не трогает `price`.
- UI адаптивен.
