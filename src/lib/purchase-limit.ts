// Сколько единиц товара можно положить в корзину и заказать.
//
// Остаток ограничивает обычный товар, но не товар «под заказ»: его заказывают
// под поставку (orderable = true), и stock для него не предел.

export function maxPurchasable(product: {
  stock: number;
  orderable: boolean;
}): number {
  return product.orderable ? Number.MAX_SAFE_INTEGER : Math.max(0, product.stock);
}
