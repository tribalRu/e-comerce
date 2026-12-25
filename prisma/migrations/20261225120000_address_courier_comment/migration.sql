-- Комментарий курьеру в адресе покупателя
ALTER TABLE "Address" ADD COLUMN "courierComment" TEXT NOT NULL DEFAULT '';
