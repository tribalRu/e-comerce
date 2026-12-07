// Расчёт позиций заказа с учётом шиппера (общая логика оформления и тестов).
//
// Надбавка за шиппер берётся из настроек сайта и применяется за единицу.
// Если админ снял признак шиппера у товара, а в корзине остался withShipper,
// позиция нормализуется (без надбавки): покупатель не платит за недоступную
// опцию и не застревает на оформлении.

export interface OrderLineInput {
  quantity: number;
  withShipper: boolean;
  product: { price: number; shipperAvailable: boolean };
}

export interface PricedOrderLine {
  withShipper: boolean;
  /** Надбавка за шиппер, ₽ за единицу (0, если шиппер не выбран или недоступен) */
  shipperFee: number;
}

export interface PricedOrder {
  total: number;
  items: PricedOrderLine[];
}

export function priceOrderItems(
  lines: OrderLineInput[],
  shipperSurcharge: number,
): PricedOrder {
  let total = 0;
  const items = lines.map((line) => {
    const withShipper = line.withShipper && line.product.shipperAvailable;
    const shipperFee = withShipper ? shipperSurcharge : 0;
    total += line.quantity * (line.product.price + shipperFee);
    return { withShipper, shipperFee };
  });
  return { total, items };
}
