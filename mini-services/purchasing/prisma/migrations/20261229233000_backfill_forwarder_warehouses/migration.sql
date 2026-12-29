-- Бэкфилл: у существующих форвардеров должен быть одноимённый склад-форвардер
-- в той же стране (для новых записей он создаётся в createForwarder).
INSERT INTO "Warehouse" ("id", "name", "kind", "country", "address", "status", "createdAt", "updatedAt")
SELECT
  'fwd-' || "id",
  "name",
  'forwarder',
  "country",
  '',
  'active',
  CAST(strftime('%s', 'now') AS INTEGER) * 1000,
  CAST(strftime('%s', 'now') AS INTEGER) * 1000
FROM "Forwarder" AS f
WHERE NOT EXISTS (
  SELECT 1 FROM "Warehouse" AS w
  WHERE w."name" = f."name" AND w."country" = f."country"
);
