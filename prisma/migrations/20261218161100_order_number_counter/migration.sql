-- CreateTable
CREATE TABLE "Counter" (
    "name" TEXT NOT NULL PRIMARY KEY,
    "value" INTEGER NOT NULL
);

-- Стартовое значение счётчика заказов: продолжаем после максимального
-- существующего номера (старые номера были случайными, повторяться нельзя).
INSERT INTO "Counter" ("name", "value")
SELECT 'order', COALESCE(MAX(CAST(SUBSTR("number", 4) AS INTEGER)), 0)
FROM "Order";
