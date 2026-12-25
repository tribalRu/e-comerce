-- FTS5-индекс каталога: ускоряет поиск и снимает full-scan с Product.
-- Триггеры держат индекс синхронным при любых записях (API, импорт, seed).
CREATE VIRTUAL TABLE "ProductFts" USING fts5(
  "name",
  "description",
  "brand",
  "brandOriginal",
  "sourceName",
  "searchTerms",
  "sourceCodes",
  content='Product',
  content_rowid='id',
  tokenize='unicode61 remove_diacritics 2'
);

INSERT INTO "ProductFts" (
  "rowid", "name", "description", "brand", "brandOriginal", "sourceName", "searchTerms", "sourceCodes"
)
SELECT
  "id", "name", "description", "brand", "brandOriginal", "sourceName", "searchTerms", "sourceCodes"
FROM "Product";

CREATE TRIGGER "ProductFts_ai" AFTER INSERT ON "Product" BEGIN
  INSERT INTO "ProductFts" (
    "rowid", "name", "description", "brand", "brandOriginal", "sourceName", "searchTerms", "sourceCodes"
  ) VALUES (
    new."id", new."name", new."description", new."brand", new."brandOriginal", new."sourceName", new."searchTerms", new."sourceCodes"
  );
END;

CREATE TRIGGER "ProductFts_ad" AFTER DELETE ON "Product" BEGIN
  INSERT INTO "ProductFts" (
    "ProductFts", "rowid", "name", "description", "brand", "brandOriginal", "sourceName", "searchTerms", "sourceCodes"
  ) VALUES (
    'delete', old."id", old."name", old."description", old."brand", old."brandOriginal", old."sourceName", old."searchTerms", old."sourceCodes"
  );
END;

CREATE TRIGGER "ProductFts_au" AFTER UPDATE OF
  "name", "description", "brand", "brandOriginal", "sourceName", "searchTerms", "sourceCodes"
ON "Product" BEGIN
  INSERT INTO "ProductFts" (
    "ProductFts", "rowid", "name", "description", "brand", "brandOriginal", "sourceName", "searchTerms", "sourceCodes"
  ) VALUES (
    'delete', old."id", old."name", old."description", old."brand", old."brandOriginal", old."sourceName", old."searchTerms", old."sourceCodes"
  );
  INSERT INTO "ProductFts" (
    "rowid", "name", "description", "brand", "brandOriginal", "sourceName", "searchTerms", "sourceCodes"
  ) VALUES (
    new."id", new."name", new."description", new."brand", new."brandOriginal", new."sourceName", new."searchTerms", new."sourceCodes"
  );
END;
