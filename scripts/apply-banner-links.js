// Настраивает цели перехода трёх демо-баннеров через PUT /api/settings
// (тот же контракт, что валидирует админ-панель). Запуск: node scripts/apply-banner-links.js
const BASE = "http://localhost:3000";

async function main() {
  const res = await fetch(`${BASE}/api/settings`);
  if (!res.ok) throw new Error(`GET /api/settings ${res.status}`);
  const settings = await res.json();
  const items = settings.banners.items.map((b, i) => ({
    ...b,
    link:
      i === 0
        ? { type: "product", productId: 15 }
        : i === 1
          ? { type: "category", categorySlug: "playsets" }
          : { type: "collection", collectionSlug: "zimnyaya-skazka" },
  }));
  const put = await fetch(`${BASE}/api/settings`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      banners: { items, visible: settings.banners.visible, interval: settings.banners.interval },
    }),
  });
  const body = put.status === 200 ? await put.json() : await put.json().catch(() => null);
  console.log(
    JSON.stringify({ status: put.status, error: body && body.error, links: body && body.banners ? body.banners.items.map((b) => b.link) : null }, null, 2)
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
