-- Поставщик уникален по паре «Название + Страна»: одинаковые названия
-- в разных странах допустимы.
DROP INDEX "Supplier_name_key";
CREATE UNIQUE INDEX "Supplier_name_country_key" ON "Supplier"("name", "country");
