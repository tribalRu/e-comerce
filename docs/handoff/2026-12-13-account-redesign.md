# Handoff: редизайн ЛК и авторизация (2026-12-13)

Документ для продолжения работы в новой сессии. Прочитайте его целиком перед действиями.

## Проект

E-commerce «Zetashop» (Next.js App Router + Prisma/SQLite), корень репозитория
`E:\Project\e-comerce`. Importer-микросервис в `mini-services/importer/`.
Production: Debian-сервер `192.168.1.74`, `/opt/catalog`, systemd-юниты
`catalog-site`, `catalog-importer`, `catalog-worker`.
Правила проекта — `AGENTS.md` (обязательно к прочтению).

## Что уже сделано (запушено в main)

- **Авторизация покупателей на Better Auth** (`better-auth@1.7.30`): модели
  `user/session/account/verification`, API `/api/auth/[...all]`, конфиг
  `src/lib/auth.ts`, клиент `src/lib/auth-client.ts`.
- Регистрация/вход модалкой (`auth-dialog.tsx`), подтверждение email через
  Resend (`src/lib/email.ts`), сброс пароля (`reset-password-card.tsx`,
  маршрут `?reset=1&token=…`), проверка слабых паролей
  (`password-strength.ts`), сессия 30 дней со скользящим продлением.
- API списков и адресов: `/api/lists`, `/api/lists/sync`,
  `/api/account/addresses`, `/api/account/orders`; заказы привязаны к
  `Order.userId`.
- ЛК: `src/components/shop/account-page.tsx` (обзор `?account=1` и
  «Настройки» `?account=settings`), страница избранного `?favorites=1`
  (`favorites-page.tsx`), недавно просмотренные (`recently-viewed.ts`).
- Корзина и оформление: `cart-page.tsx`, `checkout-dialog.tsx`
  (предзаполнение из аккаунта, выбор сохранённого адреса, ПВЗ, срок доставки).
- Виджеты ПВЗ: Яндекс (`yandex-pvz-widget.tsx`) и Почта России
  (`pochta-pvz-widget.tsx`, id 64270).

## Незаконченная задача: экран «Настройки» по референсу Target

Текущий экран «Настройки» показывает две карточки («Обо мне», «Адреса») с
формами, всегда раскрытыми. Референс заказчика: компактные строки в две
колонки — крупная иконка слева, заголовок и описание, справа подчёркнутая
ссылка («Изменить», «Все адреса»), а формы открываются по ссылке.

### План (согласован с заказчиком)

1. «Обо мне» → диалог с редактированием имени.
2. «Вход и безопасность» → диалог: смена пароля + «выйти на всех устройствах».
3. «Адреса» → диалог/экран со списком адресов и добавлением (перенести текущий
   блок внутрь).
4. Иконки `size-10`, строки в сетке `sm:grid-cols-2`, ссылки справа.
5. Заглушки «Связанные аккаунты», «Предпочтения».

Заказчик настаивает на точном соответствии референсу, а не на «карточках с
формой».

## Конвенции работы

- TDD там, где есть тесты; после каждой правки `bun run typecheck`,
  `bun run lint`, `bun run test:site` (всего тестов сейчас ~402).
- Файл `product-edit-page.tsx` и `account-page.tsx` большие и хрупкие:
  делать точечные изменения и проверять после каждого шага.
- Коммиты осмысленные, с русским сообщением; push в `github main`.
- Деплой сайта:
  `git pull --ff-only`, `bun install --linker=hoisted` при смене зависимостей,
  миграции при остановленном сайте с env из `/etc/catalog/site.env`,
  `bun run build` (тоже с env), `systemctl restart catalog-site`.
- Env на сервере: `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`,
  `RESEND_API_KEY`, `EMAIL_FROM=mail@notification.zetashop.top`.

## С чего начать в новой сессии

1. Прочитать `AGENTS.md`, этот файл и `src/components/shop/account-page.tsx`.
2. Открыть экран `?account=settings`, сравнить с референсом.
3. Выполнить план выше по шагам, сверяя после каждого шага typecheck/lint/тесты.
