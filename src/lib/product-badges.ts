// Эффективный бейдж товара: «Новинка» действует по таймеру (newUntil),
// остальные бейджи — как есть. Таймер вычисляется при чтении, без фоновых
// задач: по истечении 30 дней бейдж просто перестаёт отображаться.

export function effectiveBadge(
  product: { badge: string | null; newUntil?: Date | string | null },
  now: number = Date.now(),
): string | null {
  if (product.badge !== "new") return product.badge;

  // Старые записи без срока считаются новинкой (таймер включается при правке).
  if (product.newUntil === null || product.newUntil === undefined) return "new";

  const until =
    product.newUntil instanceof Date
      ? product.newUntil.getTime()
      : Date.parse(product.newUntil);

  return Number.isFinite(until) && until > now ? "new" : null;
}
