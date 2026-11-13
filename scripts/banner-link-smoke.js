// Временный смоук-тест клика по баннеру: PUT /api/settings со всеми типами
// перехода + отрицательные проверки (несуществующие цели / тип). Запуск:
// node scripts/banner-link-smoke.js (порт: $env:BASE='http://localhost:3001')
const BASE = process.env.BASE ?? "http://localhost:3001";

async function put(settings, items) {
  const res = await fetch(`${BASE}/api/settings`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      banners: { items, visible: settings.banners.visible, interval: settings.banners.interval },
    }),
  });
  let body = null;
  try {
    body = await res.json();
  } catch {}
  return { status: res.status, error: body && body.error ? body.error : null, links: body && body.banners ? body.banners.items.map((b) => b.link) : null };
}

async function main() {
  const res = await fetch(`${BASE}/api/settings`);
  if (!res.ok) throw new Error(`GET /api/settings ${res.status}`);
  const settings = await res.json();
  const items = settings.banners.items;

  // Сохраняем исходные баннеры, чтобы восстановить их после тестов
  const original = items.map((b) => ({ ...b, link: { type: "none" } }));

  const linked = items.map((b, i) => ({
    ...b,
    link:
      i === 0
        ? { type: "product", productId: 15 }
        : i === 1
          ? { type: "category", categorySlug: "playsets" }
          : { type: "collection", collectionSlug: "zimnyaya-skazka" },
  }));

  const results = {};
  results.okAllTypes = await put(settings, linked);
  results.badProduct = await put(
    settings,
    linked.map((b, i) => (i === 0 ? { ...b, link: { type: "product", productId: 999 } } : b))
  );
  results.badCategory = await put(
    settings,
    linked.map((b, i) =>
      i === 1 ? { ...b, link: { type: "category", categorySlug: "nope" } } : b
    )
  );
  results.badCollection = await put(
    settings,
    linked.map((b, i) =>
      i === 2 ? { ...b, link: { type: "collection", collectionSlug: "nope" } } : b
    )
  );
  results.badType = await put(
    settings,
    linked.map((b, i) => (i === 0 ? { ...b, link: { type: "home" } } : b))
  );
  results.badShape = await put(
    settings,
    linked.map((b, i) => (i === 0 ? { ...b, link: "product:15" } : b))
  );

  // Восстановление исходного списка (все переходы — none)
  results.restore = await put(settings, original);

  console.log(JSON.stringify(results, null, 2));
}

main().catch((error) => {
  console.error("SMOKE FAIL", error);
  process.exit(1);
});
