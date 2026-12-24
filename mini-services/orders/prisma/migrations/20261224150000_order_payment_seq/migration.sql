-- Счётчик номеров инвойсов на заказе: удалённые номера не переиспользуются
ALTER TABLE "Order" ADD COLUMN "paymentSeq" INTEGER NOT NULL DEFAULT 0;

UPDATE "Order"
SET "paymentSeq" = COALESCE(
    (SELECT MAX("sequence") FROM "Payment" WHERE "Payment"."orderId" = "Order"."id"),
    0
);
