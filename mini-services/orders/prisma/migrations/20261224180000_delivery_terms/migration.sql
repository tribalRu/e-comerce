-- Снимок ожидаемого срока доставки и дата получения заказа
ALTER TABLE "Order" ADD COLUMN "deliveryInfo" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Order" ADD COLUMN "deliveredAt" DATETIME;

-- Справочник сроков доставки по областям/городам для ТК
CREATE TABLE "DeliveryTerm" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "carrier" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "days" INTEGER NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'manual',
    "samples" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

CREATE UNIQUE INDEX "DeliveryTerm_carrier_region_city_key" ON "DeliveryTerm"("carrier", "region", "city");
CREATE INDEX "DeliveryTerm_carrier_city_idx" ON "DeliveryTerm"("carrier", "city");
