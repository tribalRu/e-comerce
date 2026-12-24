-- Банк платежа и настраиваемый справочник банков
ALTER TABLE "Payment" ADD COLUMN "bank" TEXT NOT NULL DEFAULT '';

CREATE TABLE "PaymentBank" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX "PaymentBank_name_key" ON "PaymentBank"("name");
