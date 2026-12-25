-- Убираем комментарий курьеру: курьерской доставки нет, доставка только в ПВЗ/отделения
ALTER TABLE "Address" DROP COLUMN "courierComment";
