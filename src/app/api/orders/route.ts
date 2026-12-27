// POST /api/orders — оформление заказа из текущей корзины.
// Контракт (worklog.md): body { customerName, phone, email?, address,
// delivery: "pickup"|"courier", payment: "card"|"cash", comment? }.
// Создаёт Order (number = КМ-<6 случайных цифр>, total = subtotal, снапшот items
// в OrderItem), очищает корзину, 201 { ok: true, order: { id, number, total, itemsCount,
// items: [{ productId, withShipper, shipperFee }] } }.
// Перед созданием проверяются status = "published" и stock >= quantity у всех
// товаров корзины; иначе 409 и корзина не очищается.

import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { isPublished } from "@/lib/product-filters";
import { readCartId } from "../cart/_state";
import { auth } from "@/lib/auth";
import { maxPurchasable } from "@/lib/purchase-limit";
import { priceOrderItems } from "./_pricing";
import { notifyAdminNewOrder, notifyCustomerOrderStatus } from "@/lib/telegram-notify";
import { createOrderInOrders, OrdersUnavailableError } from "@/lib/orders-client";
import { fetchStockAvailability } from "@/lib/purchasing-client";
import { lookupDeliveryInfo } from "@/lib/delivery-lookup";
import { orderEmail, sendEmail, senderAddress } from "@/lib/email";
import { isCompletePhone } from "@/lib/phone";

// Снапшот картинки должен открываться из админки orders (другой порт),
// поэтому локальный путь /images/... делаем абсолютным от публичного адреса сайта.
function snapshotImageUrl(image: string): string {
  if (!image.startsWith("/")) return image;
  const base = (process.env.BETTER_AUTH_URL ?? "").replace(/\/+$/, "");
  return base ? `${base}${image}` : image;
}

type OrderBody = {
  customerName?: unknown;
  phone?: unknown;
  email?: unknown;
  address?: unknown;
  addressParts?: unknown;
  pointId?: unknown;
  carrier?: unknown;
  deliveryInfo?: unknown;
  delivery?: unknown;
  payment?: unknown;
  comment?: unknown;
  idempotencyKey?: unknown;
};

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    if (body === null || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { error: "Некорректное тело запроса" },
        { status: 400 }
      );
    }
    const data = body as OrderBody;

    // Корзина (cookie может не быть — тогда она пуста)
    const cartId = await readCartId();
    const cartItems = cartId
      ? await db.cartItem.findMany({
          where: { cartId },
          orderBy: { createdAt: "asc" },
          include: { product: true },
        })
      : [];

    if (!cartId || cartItems.length === 0) {
      return NextResponse.json({ error: "Корзина пуста" }, { status: 400 });
    }

    // Продаём только опубликованные товары и не больше остатка: если хотя бы
    // одна позиция снята с публикации или quantity > stock, заказ не создаём.
    const unavailable = cartItems.find((item) => !isPublished(item.product));
    if (unavailable) {
      return NextResponse.json(
        {
          error: `Товар «${unavailable.product.name}» недоступен для заказа — обновите корзину и попробуйте снова`,
        },
        { status: 409 }
      );
    }

    const insufficient = cartItems.find(
      (item) => item.quantity > maxPurchasable(item.product)
    );
    if (insufficient) {
      const available = Math.max(0, insufficient.product.stock);
      return NextResponse.json(
        {
          error: `Товар «${insufficient.product.name}»: доступно ${available} шт., в корзине ${insufficient.quantity} шт. Уменьшите количество.`,
        },
        { status: 409 }
      );
    }

    // Остатки в сервисе закупок: если товар там учитывается (есть записи Stock),
    // проверяем суммарное доступное количество. Сервис недоступен — работаем по
    // локальному Product.stock (проверка выше).
    const purchasingStock = await Promise.all(
      cartItems.map(async (item) => ({
        item,
        availability: item.product.orderable ? null : await fetchStockAvailability(item.productId),
      })),
    );
    const purchasingShortage = purchasingStock.find(
      ({ item, availability }) =>
        availability !== null &&
        availability.tracked &&
        item.quantity > availability.available,
    );
    if (purchasingShortage?.availability) {
      return NextResponse.json(
        {
          error: `Товар «${purchasingShortage.item.product.name}»: на складах доступно ${purchasingShortage.availability.available} шт., в корзине ${purchasingShortage.item.quantity} шт. Уменьшите количество.`,
        },
        { status: 409 }
      );
    }

    // Валидация полей
    const customerName =
      typeof data.customerName === "string" ? data.customerName.trim() : "";
    if (customerName.length < 2) {
      return NextResponse.json(
        { error: "Укажите имя (минимум 2 символа)" },
        { status: 400 }
      );
    }

    const phone = typeof data.phone === "string" ? data.phone : "";
    if (!isCompletePhone(phone)) {
      return NextResponse.json(
        { error: "Укажите корректный телефон (10 цифр)" },
        { status: 400 }
      );
    }

    if (data.delivery !== "pickup" && data.delivery !== "courier") {
      return NextResponse.json(
        { error: "Укажите способ доставки (pickup или courier)" },
        { status: 400 }
      );
    }
    const delivery = data.delivery;

    if (data.payment !== "card" && data.payment !== "cash") {
      return NextResponse.json(
        { error: "Укажите способ оплаты (card или cash)" },
        { status: 400 }
      );
    }
    const payment = data.payment;

    // id ПВЗ/отделения выбранной ТК (из виджета в кабинете) - служебный
    const pointId =
      typeof data.pointId === "string" && data.pointId.trim() !== ""
        ? data.pointId.trim().slice(0, 64)
        : null;

    const address =
      typeof data.address === "string" ? data.address.trim() : "";
    if (delivery === "courier" && address.length < 5) {
      return NextResponse.json(
        { error: "Укажите адрес доставки (минимум 5 символов)" },
        { status: 400 }
      );
    }

    // Части адреса отдельно (необязательны: старый клиент присылает только address)
    const partsRaw =
      typeof data.addressParts === "object" && data.addressParts !== null
        ? (data.addressParts as Record<string, unknown>)
        : {};
    const part = (key: string, max = 200): string =>
      typeof partsRaw[key] === "string" ? (partsRaw[key] as string).trim().slice(0, max) : "";
    const addressParts = {
      region: part("region"),
      city: part("city"),
      street: part("street"),
      line2: part("line2"),
      postalCode: part("postalCode", 10),
    };

    // ТК: только известные значения, иначе пусто
    const carrier =
      data.carrier === "post" || data.carrier === "yandex" || data.carrier === "ozon"
        ? data.carrier
        : "";

    // Снимок ожидаемого срока: из выбранного адреса/виджета или из справочника
    const providedDeliveryInfo =
      typeof data.deliveryInfo === "string"
        ? data.deliveryInfo.trim().slice(0, 200)
        : "";
    const deliveryInfo =
      delivery === "courier"
        ? providedDeliveryInfo ||
          (await lookupDeliveryInfo({
            carrier,
            city: addressParts.city,
            region: addressParts.region,
            postalCode: addressParts.postalCode,
          }).catch(() => ""))
        : "";

    const email =
      typeof data.email === "string" && data.email.trim() !== ""
        ? data.email.trim()
        : null;
    const comment =
      typeof data.comment === "string" && data.comment.trim() !== ""
        ? data.comment.trim()
        : null;

    // Ключ идемпотентности: повтор после таймаута не создаст второй заказ
    const idempotencyKey =
      typeof data.idempotencyKey === "string" ? data.idempotencyKey.trim() : "";
    if (idempotencyKey.length < 8 || idempotencyKey.length > 100) {
      return NextResponse.json(
        { error: "Некорректный ключ оформления — обновите страницу" },
        { status: 400 }
      );
    }

    // Заказ привязывается к покупателю, если он вошёл (гость - без userId).
    const session = await auth.api.getSession({ headers: request.headers });
    const userId = session?.user.id ?? null;

    const count = cartItems.reduce((sum, item) => sum + item.quantity, 0);
    // Надбавка за шиппер из настроек + расчёт позиций (цена серверная).
    const shipperSettings = await db.siteSettings.findUnique({
      where: { id: 1 },
      select: { shipperSurcharge: true },
    });
    const pricing = priceOrderItems(
      cartItems,
      shipperSettings?.shipperSurcharge ?? 0,
    );
    const subtotal = pricing.total;

    // Заказ создаётся в отдельном сервисе orders (своя БД): сюда пишем только
    // очистку корзины и после успеха. Повтор с тем же ключом вернёт тот же заказ.
    const order = await createOrderInOrders({
      idempotencyKey,
      userId,
      cartId,
      customerName,
      phone,
      email,
      address: address.length > 0 ? address : null,
      addressParts,
      pointId,
      carrier,
      deliveryInfo,
      delivery,
      payment,
      comment,
      total: subtotal,
      items: cartItems.map((item, index) => ({
        productId: item.productId,
        name: item.product.name,
        // EN-оригинал для админки заказов (у товара без источника - пусто)
        nameOriginal: item.product.sourceName ?? "",
        // Коды производителя для будущих закупок - снимаем в момент покупки
        sourceCodes: item.product.sourceCodes ?? "",
        // Абсолютный URL: картинку открывает админка orders на другом порту
        image: snapshotImageUrl(item.product.image),
        price: item.product.price,
        quantity: item.quantity,
        // Снапшот шиппера на момент заказа (нормализованный признак + надбавка)
        withShipper: pricing.items[index]?.withShipper ?? false,
        shipperFee: pricing.items[index]?.shipperFee ?? 0,
        // Предоплата за единицу: для заказных кукол
        prepaymentAmount: item.product.prepaymentAmount ?? 0,
      })),
    });
    await db.cartItem.deleteMany({ where: { cartId } });

    // Уведомления в Telegram не задерживают ответ и не ломают заказ (soft-fail)
    const notifyItems = cartItems.map((item) => ({
      name: item.product.name,
      quantity: item.quantity,
      image: item.product.image,
    }));
    void Promise.allSettled([
      notifyCustomerOrderStatus(
        {
          userId,
          number: order.number,
          total: order.total,
          items: notifyItems,
          prepaymentExpected: order.prepaymentExpected,
        },
        "new",
      ),
      notifyAdminNewOrder({
        number: order.number,
        total: order.total,
        customerName,
        phone,
        delivery,
        items: notifyItems,
      }),
    ]);

    // Письмо-подтверждение заказа на почту из формы (best-effort)
    if (email) {
      void sendEmail({
        to: email,
        from: senderAddress("orders"),
        ...orderEmail({
          name: customerName,
          order: {
            id: order.id,
            number: order.number,
            total: order.total,
            status: "new",
            delivery,
            address: address.length > 0 ? address : null,
            payment,
            createdAt: order.createdAt,
            prepaymentExpected: order.prepaymentExpected,
          },
          items: cartItems.map((item) => ({
            name: item.product.name,
            nameOriginal: item.product.sourceName ?? "",
            quantity: item.quantity,
            price: item.product.price,
            image: snapshotImageUrl(item.product.image),
          })),
        }),
      });
    }

    return NextResponse.json(
      {
        ok: true,
        order: {
          id: order.id,
          number: order.number,
          total: order.total,
          itemsCount: count,
          // Готово к выводу в ЛК: по каждой позиции выбран ли шиппер и надбавка
          items: cartItems.map((item, index) => ({
            productId: item.productId,
            withShipper: pricing.items[index]?.withShipper ?? false,
            shipperFee: pricing.items[index]?.shipperFee ?? 0,
          })),
        },
      },
      { status: 201 }
    );
  } catch (error) {
    // Сервис заказов лёг: корзина не тронута, покупатель может повторить
    if (error instanceof OrdersUnavailableError) {
      return NextResponse.json(
        { error: "Сервис заказов временно недоступен — попробуйте ещё раз через минуту" },
        { status: 502 },
      );
    }
    console.error("POST /api/orders:", error);
    return NextResponse.json({ error: "Внутренняя ошибка сервера" }, { status: 500 });
  }
}
