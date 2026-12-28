-- Форвардер уникален по паре «Название + Страна»: одинаковые названия
-- в разных странах допустимы.
DROP INDEX "Forwarder_name_key";
CREATE UNIQUE INDEX "Forwarder_name_country_key" ON "Forwarder"("name", "country");
