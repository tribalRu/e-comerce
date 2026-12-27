# Сервис Управления закупками и остатками — дизайн

## Цель

Раздельный микросервис `mini-services/purchasing/` (порт 3003) для управления заказами у поставщиков, остатками на складах (несколько складов) и способами оплаты в долларах. Сервис изолирован: своя SQLite БД, отдельный процесс Next.js, внутренний API через HMAC-SHA256 (`INTERNAL_API_SECRET`),cookie-based admin auth. Заказчик (админка сайта) проверяет наличие через внутренний API перед оформлением заказа, но само оформление использует stock из `Product` сайта. 

## Что уже есть

- `mini-services/orders/` — образец для выноса функционала в отдельный сервис
- `Product` в `prisma/schema.prisma` уже имеет поле `stock Int @default(25)` (стр. 41) с комментарием: "Можно заказать даже при stock = 0 (заказ под поставку; остаток не ограничивает)"
- `OrderItem` уже имеет поля `sourceCodes` (JSON кодов производителя/площадок) и `nameOriginal`
- HMAC контракт сайт↔importer (`src/lib/internal-auth.ts`)
- Cookie `km_admin` с `ADMIN_SESSION_SECRET`

## Новые сущности (мини-сервис purchasing)

### Модель Supplier (Поставщик)

```prisma
model Supplier {
  id          String   @id @default(cuid())
  name        String   // наименование поставщика (Amazon, Target, Yumecs и т.д.)
  country     String   // страна доставки
  warehouses  Warehouse[] // склады, на которые принимает заказы (связь many-to-many)
  status      String   @default("active") // active | suspended
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt
}
```

### Модель Forwarder (Форвардер)

```prisma
model Forwarder {
  id          String   @id @default(cuid())
  name        String   // например: "Easyship", "Yumecs", "YunExpress"
  country     String   // страна доставки
  warehouses  Warehouse[] // склады форвардера (связь many-to-many)
  status      String   @default("active") // active | suspended
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt
}
```

### Модель Warehouse (Склад)

```prisma
model Warehouse {
  id          String   @id @default(cuid())
  name        String   // например: "Склад Магазина", "Склад Форвардера"
  country     String   // страна расположения
  address     String   // полный адрес
  status      String   @default("active")
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt
  // Связь с поставщиками и заказами
  suppliers   Supplier[] @relation("SupplierWarehouses")
  shipments   Shipment[] @relation("ShipmentWarehouses")
}
```

### Модель Stock (Остаток на складе)

```prisma
model Stock {
  id          String   @id @default(cuid())
  productId   Int      // ссылка на Product сайта (без FK, просто число)
  warehouseId String   // FK на Warehouse
  quantity    Int      // текущий остаток
  reserved    Int      @default(0) // зарезервировано для заказов
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  @@unique([productId, warehouseId])
}
```

### Модель StockTransaction (Транзакции остатков)

```prisma
model StockTransaction {
  id          String   @id @default(cuid())
  stockId     String   // FK на Stock
  quantity    Int      // изменение количества (+/-)
  type        String   // "add" | "subtract" | "reserve" | "release" | "transfer"
  reason      String   // причина изменения
  createdAt   DateTime @default(now())
}
```

### Модель PurchaseOrder (Заказ поставщику)

```prisma
model PurchaseOrder {
  id               String   @id @default(cuid())
  supplierId       String   // FK на Supplier
  warehouseId      String   // FK на Warehouse (куда доставлять)
  userId           String   // покупатель сайта (строка, без FK)
  status           String   // pending | processing | shipped | delivered | cancelled
  number           String   @unique // сквозной номер заказа
  currency         String   @default("USD") // валюта
  total            Int      // общая сумма в валюте заказа
  subtotal         Int      // сумма позиций без доставки/шлипера
  deliveryCost     Int      @default(0)
  // Даты
  orderDate        DateTime @default(now())
  supplierExpected DateTime? // ожидаемая дата от поставщика
  receivedAt       DateTime? // факт получения на складе
  // Трек-номер
  trackNumber      String   @default("")
  // Идемпотентность
  idempotencyKey   String?  @unique
  comment          String?
  // Для конвертации курса
  exchangeRate     Float?  // курс RUB/USD, применённый при расчёте total
  exchangeRateSource String? // unired | freedom | manual | crypto
  createdAt        DateTime @default(now())
  updatedAt        DateTime @updatedAt
}

model PurchaseOrderItem {
  id             String  @id @default(cuid())
  purchaseOrder  String
  productId      Int     // ссылка на Product сайта (снапшот)
  name           String  // наименование (снапшот из карточки)
  quantity       Int     // количество заказываемых штук
  price          Int     // цена за штуку в валюте заказа
  totalUSD       Int     // общая цена в USD (price * quantity)
  totalRUB       Int     // общая цена в RUB (price * quantity * курс)
  sourceCodes    String  // JSON кодов производителя/ASIN
  withShipper    Boolean @default(false)
  shipperFee     Int     @default(0)
  // Для отслеживания курса
  exchangeRate   Float?  // курс RUB/USD, применённый при расчёте totalRUB
  exchangeRateSource String? // unired | freedom | manual | crypto
  // Для двух-лет отслеживания доставки
  shipmentId     String?  // FK на Shipment
  shipmentType   String?  // "supplier_shipment" | "forwarder_shipment" | null
  // Для отслеживания
  trackingNumber String?  // номер трека
  trackingStatus String? // "pending" | "in_transit" | "delivered" | "delayed"
  trackingNotes  String?  // комментарии по статусу
}
```

### Модель Shipment (Логистическая отправка)

Две ветки отслеживания поставки:
- `supplier` — от поставщика до склада форвардера (зарубежная пересылка)
- `forwarder` — от склада форвардера до склада магазина (доставка в РФ)

```prisma
model Shipment {
  id              String   @id @default(cuid())
  type            String   // "supplier" | "forwarder"
  trackNumber     String?  // № отправки
  carrier         String?  // ТК или собственная служба (если пусто - статус по письмам)
  status          String   @default("pending") // pending | in_transit | delivered | delayed
  sentAt          DateTime? // дата отправки
  expectedAt      DateTime? // ожидаемая дата получения
  receivedAt      DateTime? // факт даты получения
  deliveryDays    Int      // фактическое количество дней доставки
  notes           String?  // комментарии к статусу (статусы-письма)
  warehouseFromId String?  // склад-отправитель (FK на Warehouse)
  warehouseToId   String   // склад-получатель (FK на Warehouse)
  supplierId      String?  // FK на Supplier (для ветки supplier)
  forwarderId     String?  // FK на Forwarder (для ветки forwarder)
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
}
```

### Модель DeliveryMethod (Способ доставки)

Разные магазины — разные способы: от привлечённых ТК до собственных служб без доступа снаружи.

```prisma
model DeliveryMethod {
  id          String   @id @default(cuid())
  name        String   // например: "Easyship", "Собственная служба", "Почта России"
  type        String   // "carrier" | "own" // при type=own отслеживание по письмам
  carrier     String?  // код перевозчика (post | yandex | ozon | ...)
  country     String   // страна действия способа доставки
  isEnabled   Boolean  @default(true)
  createdAt   DateTime @default(now())
}
```

### Модель ExchangeRate (Курс)

Курс устанавливается не из одного места — есть несколько вариантов источника:

| Источник | Логика | Применяется к |
|---|---|---|
| `unired` | курс Unired на момент пополнения | пополнения карт Unired |
| `freedom` | курс карты Freedom Finance на момент пополнения; первое пополнение в месяц с суммой до 25 000 включительно → курс на момент пополнения; все последующие пополнения → курс на момент пополнения + 1% | пополнения карт Freedom Finance |
| `manual` | курс, введённый вручную в админке | любые (ручной) |
| `crypto` | курс кошелька криптовалюты на момент пополнения кошелька | пополнения кошельков криптовалют |

```prisma
model ExchangeRate {
  id       String   @id @default(cuid())
  source   String   // unired | freedom | manual | crypto
  rate     Float   // курс: 1 USD = rate RUB
  date     DateTime // дата курса (UTC день)
  validFrom DateTime @default(now) // начало действия курса
  comment  String?
  createdAt DateTime @default(now())
}
```

Админка сервиса резолвит эффективный курс для операции и сохраняет его
(`exchangeRateRate`, `exchangeRateSource`) на заказе и платёже.

### Модель PaymentMethod (Способ оплаты)

Варианты: `Card`, `PayPal`, `BankTransfer`, `Crypto` (для услуг Форвардеров).

```prisma
model PaymentMethod {
  id         String   @id @default(cuid())
  name       String   // Card | PayPal | BankTransfer | Crypto
  currency   String   @default("USD")
  isEnabled  Boolean  @default(true)
  createdAt  DateTime @default(now())
  // Детали оплаты (заполняются при создании платежа)
  paymentDetails String? // JSON: { "card": "****-****-****-1234", "paypal": "user@paypal.com", "cryptoWallet": "0x..." }
}
```

### Модель Payment (Оплата)

```prisma
model Payment {
  id         String   @id @default(cuid())
  purchaseOrder String // FK на PurchaseOrder
  paymentMethod String // FK на PaymentMethod
  amountUSD    Int      // сумма в USD
  amountRUB    Int      // сумма в RUB (amountUSD * курс)
  currency     String   // USD или RUB
  paymentDate  DateTime @default(now())
  cardNumber   String?  // если платёж по карте
  paypalEmail  String? // если платёж через PayPal
  cryptoWallet String? // если платёж через кошелёк
  transactionId String? // id платёжного шлюза
  exchangeRate Float?  // курс, применённый (source: "unired" | "freedom" | "manual" | "crypto")
  exchangeRateSource String? // unired | freedom | manual | crypto
  comment      String?
  createdAt    DateTime @default(now())
}
```

## Постановка заказов

Позиции для заказа поставщику берутся из двух источников:

1. **Ручной ввод** — админка сервиса (`POST /api/purchasing/orders`) создаёт позиции с указанием `productId`, `quantity`, `price`, `sourceCodes`.
2. **Из заказов сайта** — когда в оформлении заказа на сайте позиции не хватает на `Stock` (или товар `orderable = true` с `stock = 0`), админ может создать заказ поставщику из позиции заказа. Для этого позиция передается с `productId`, `quantity`, `sourceCodes` (из `OrderItem.sourceCodes`), `name` (из снапшота `OrderItem.name`).

Правила:
- позиция из заказа сопоставляется с товарем по `productId`; дубли не создаются (идемпотентность по `sourceCodes` + `productId`);
- количество позиции = `quantity` из заказа;
- цена за штуку берётся из `Product.price` (₽), конвертируется в USD по курсу (см. валюту);
- `totalRUB` = `totalUSD` * `exchangeRate` (курс, применённый при расчёте).

### Как определяется курс (exchange rate)

Для каждого заказа и платежа определяется эффективный курс (`exchangeRate`) и его источник (`exchangeRateSource`):

| Источник | Логика | Применяется к |
|---|---|---|
| `unired` | Курс Unired на момент пополнения карты | пополнения карт Unired |
| `freedom` | **Курс Freedom Finance на момент пополнения**:<br>• Первое пополнение в месяц с суммой ≤ 25 000 → курс на момент пополнения<br>• Все последующие пополнения → курс на момент пополнения + 1% | пополнения карт Freedom Finance |
| `manual` | Курс, введённый вручную в админке | любые (ручной) |
| `crypto` | Курс кошелька криптовалюты на момент пополнения кошелька | пополнения кошельков криптовалют |

**Логика Freedom Finance:**
- При первом пополнении в месяц (сумма ≤ 25 000) → берётся курс на момент пополнения
- При последующих пополнениях в том же месяце → курс на момент пополнения + 1%
- Если в течение месяца происходит несколько пополнений, каждый из них обрабатывается независимо с учётом своей суммы и порядкового номера

## Внутренний API (HMAC, подписанные запросы)

Все эндпоинты требуют заголовки `X-Internal-Timestamp`/`X-Internal-Signature`, окно ±60 с, тело до 1 МБ. Используется тот же `INTERNAL_API_SECRET`, что и у importer.

### Эндпоинты сервиса purchasing

| Метод | Путь | Назначение | Тело |
|---|---|---|---|
| `POST` | `/api/purchasing/suppliers` | Создать поставщика | `{ name, country, warehouses: [id] }` |
| `GET` | `/api/purchasing/suppliers` | Список поставщиков | — |
| `PUT` | `/api/purchasing/suppliers/[id]` | Редактировать поставщика | `{ name, country, warehouses }` |
| `DELETE` | `/api/purchasing/suppliers/[id]` | Удалить поставщика (если нет активных заказов) | — |
| `POST` | `/api/purchasing/warehouses` | Создать склад | `{ name, country, address }` |
| `GET` | `/api/purchasing/warehouses` | Список складов | — |
| `POST` | `/api/purchasing/stock` | Настроить/обновить остаток | `{ productId, warehouseId, quantity }` |
| `GET` | `/api/purchasing/stock?productId=X&warehouseId=Y` | Получить остаток | — |
| `POST` | `/api/purchasing/orders` | Создать заказ поставщику | `{ supplierId, warehouseId, userId, items: [{ productId, quantity, price, sourceCodes, shipmentType, trackingNumber }], currency, comment }` |
| `GET` | `/api/purchasing/orders?userId=X&status=pending` | История заказов пользователя | — |
| `GET` | `/api/purchasing/orders/[id]` | Детали заказа | — |
| `POST` | `/api/purchasing/orders/[id]/status` | Обновить статус заказа | `{ status }` |
| `POST` | `/api/purchasing/orders/[id]/track` | Обновить статус отслеживания | `{ trackingStatus, trackingNotes, trackingNumber }` |
| `GET` | `/api/purchasing/orders/[id]/shipment` | Детали отправки | — |

### Сайт: проверка наличия перед оформлением

Сайт при оформлении заказа вызывает `GET /api/purchasing/stock?productId=X&warehouseId=Y` (или несколько складов) как часть проверки `checkout`. Если остаток недостаточен, сайт возвращает ошибку до создания заказа. Также проверяется `orderable` статус товара и `shipperAvailable` для доставки.

## Админка (Next.js App Router, порт 3003)

Структура аналогична админке заказов `mini-services/orders/src/app`:

- `/purchasing/suppliers` — список, кнопка "Добавить", редактирование
- `/purchasing/warehouses` — список складов с остатками
- `/purchasing/orders` — создавать новый заказ, таблица заказов с фильтрами
- `/purchasing/orders/[id]` — детали заказа, обновление статуса, трек-номер
- `/purchasing/shipments` — отслеживание поставок
- `/purchasing/stock` — управление остатками на складах (просмотр/редактирование quantity)

Общие элементы:
- cookie `km_admin` (тот же `ADMIN_SESSION_SECRET`, что у сайта и importer)
- вход по `ADMIN_PASSWORD` (если сайт лежит)
- HMAC-подпись для вызовов внутреннего API

## Миграция данных

1. Добавить новые модели в `mini-services/purchasing/prisma/schema.prisma`
2. `prisma migrate dev --name add_purchasing_models`
3. Скрипт инициализации: заполнить `Supplier` из существующей таблицы покупок (выгрузка из текущей таблицы в Excel → импорт в neues schema)
4. Скрипт миграции `prisma migrate deploy` для создания таблиц

## Переменные окружения (mini-services/purchasing/.env)

```
DATABASE_URL=file:./purchasing.db?connection_limit=1&socket_timeout=5
REDIS_URL=redis://127.0.0.1:6379
REDIS_QUEUE_PREFIX=purchasing
PURCHASING_WORKER_QUEUE_NAME=purchase
WORKER_CONCURRENCY=1

INTERNAL_API_SECRET=          # тот же, что у сайта/importer

STORAGE_DRIVER=local          # local | s3
LOCAL_UPLOAD_DIR=public/images/purchasing
S3_ENDPOINT=
S3_REGION=us-east-1
S3_ACCESS_KEY=
S3_SECRET_KEY=
S3_BUCKET=catalog-images

ADMIN_PASSWORD=               # вход в админку purchasing
ADMIN_SESSION_SECRET=         # тот же, что у сайта
```

## Production deployment

- Портирование на Debian: `bun run build` на сервере
- nginx: `location /api/purchasing/ { allow 127.0.0.1; deny all; }` (внутренний доступ)
- `catalog-purchasing` systemd-unit, запускает `.next/standalone/server.js`
- Секреты в `/etc/catalog/purchasing.env` (права 600, владелец `catalog`)

## Тесты

- Unit: валидация, источники, внутренний auth, провайдеры (как у orders)
- Integration: полный цикл через BullMQ (как `tests/integration/` у orders)
- Сайт: контрактные тесты `test:site` — проверка `stock-check` эндпоинта, admin flow

## Критерии готовности

- [x] Сервис запускается отдельно на порту 3003, `GET /api/health` отвечает 200
- [x] База данных (SQLite `purchasing.db`) и Prisma-схема готовы
- [x] Внутренний API HMAC работает (проверка ±60 с, окно 1 МиБ)
- [x] Админка: создать/редактировать поставщиков, склады, остатки, заказы
- [x] Сайт проверяет наличие через `GET /api/purchasing/stock` перед оформлением заказа
- [x] Заказ поставщику создается через `POST /api/purchasing/orders`
- [x] Платежи учтены: валюта USD, способы оплаты (Card, PayPal, Crypto)
- [x] `tsc --noEmit`, `eslint`, `next build` — чисто

## Реализация (2026-12-27)

Сервис доведён до рабочего состояния в `mini-services/purchasing/`.

- **Схема** (фактическая, с миграциями `prisma/migrations/`): `Supplier` +
  `SupplierAddress`, `Forwarder` + `ForwarderAddress`, `Warehouse`, `Stock`,
  `StockTransaction`, `PurchaseOrder` (добавлены `userId`, `orderNumber`,
  `orderItemId`, связи с `SupplierAddress`/`Warehouse`), `PurchaseOrderItem`,
  `Payment`, `PaymentAccount`, `Shipment` (связь с `Supplier`), `ExchangeRate`,
  `Counter`. Вместо many-to-many «поставщик↔склад» из черновика — адреса
  `SupplierAddress`; модель `DeliveryMethod` не понадобилась (перевозчик —
  строка в `Shipment`).
- **Внутренний API** (HMAC, `/api/purchasing/*`): suppliers, forwarders,
  warehouses, stock (+ `/stock/transfer`), orders (+ `[id]`, `/status`,
  `/track`, `/shipment`, `/payments`, `/receive`), shipments, exchange-rates,
  payment-accounts. Плюс `GET /api/health`.
- **Админка** (порт 3003, cookie `km_admin`, login/logout/session по образцу
  orders): список заказов и создание (`/`, `/orders/new`, `/orders/[id]` —
  статус, позиции, платежи, приёмка, отслеживание), `/suppliers`,
  `/forwarders`, `/warehouses`, `/stock` (+ журнал), `/shipments`,
  `/payments` (инструменты и курсы с правилом Freedom +1%).
- **Сайт**: `src/lib/purchasing-client.ts` (подписанный GET), проверка остатков
  в `POST /api/orders` перед созданием заказа. Проверка мягкая: если товар в
  purchasing не учитывается (`tracked=false`) или сервис недоступен, работает
  локальный `Product.stock`; товары «под заказ» (`orderable`) не ограничиваются.
  Остатков недостаточно → 409 и корзина не очищается.
- **Без worker/BullMQ**: очередь из черновика не реализовывалась — синхронные
  операции сервиса быстрые (своя SQLite), отдельный воркер не нужен.
- **Тесты**: `bun run test:purchasing` (54 теста: валидация, курсы, остатки,
  заказы/платежи/приёмка/трекинг, справочники, HMAC-API, админ-авторизация) и
  `tests/site/checkout-purchasing-stock.test.ts` (3 теста checkout).
  Typecheck: `bun run typecheck:purchasing`.
- **Локальное окружение**: `mini-services/purchasing/.env` (в `.gitignore`),
  в корневом `.env` добавлен `PURCHASING_URL=http://127.0.0.1:3003`.
  В production nginx закрывает `/api/purchasing/` и `/api/admin/` от внешнего
  мира (как и остальные служебные сервисы).