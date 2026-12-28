-- Склад уникален по паре «Название + Страна»: одинаковые названия
-- в разных странах допустимы.
DROP INDEX "Warehouse_name_key";
CREATE UNIQUE INDEX "Warehouse_name_country_key" ON "Warehouse"("name", "country");
