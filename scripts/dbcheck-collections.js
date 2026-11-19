// Скрипт запускается как CommonJS, поэтому require здесь намеренный.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { PrismaClient } = require("@prisma/client");

const p = new PrismaClient({
  datasources: {
    db: { url: "file:E:/Project/e-comerce/prisma/dev.db" },
  },
});

Promise.all([
  p.product.count(),
  p.collection.count(),
  p.category.count(),
  p.productCollection.count(),
  p.siteSettings
    .findUnique({ where: { id: 1 } })
    .then((row) =>
      row
        ? {
            id: row.id,
            updatedAt: row.updatedAt,
            heroBanners: row.heroBanners.slice(0, 120),
            heroInterval: row.heroInterval,
            cartEnabled: row.cartEnabled,
          }
        : null
    ),
  p.$queryRawUnsafe("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").then(
    (tables) => tables.map((t) => t.name)
  ),
  p.$queryRawUnsafe("SELECT * FROM sqlite_sequence").then((rows) =>
    rows.map((row) => `${row.name}=${row.seq}`)
  ),
])
  .then(([prod, col, cat, links, settings, tables, seq]) =>
    console.log({ prod, col, cat, links, settings, tables, seq })
  )
  .catch((e) => {
    console.error("ERR", e.message);
    process.exit(1);
  })
  .finally(() => p.$disconnect());
