import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createAdminSessionToken } from "@/lib/admin-auth";
import { db } from "@/lib/db";
import { ensureImportedCategory, createDraftProduct } from "./helpers/db-helpers";
import { startFakeOrders, type FakeOrders } from "./helpers/fake-orders";
import { GET as productsList } from "@/app/api/products/route";
import { GET as productGet } from "@/app/api/products/[id]/route";
import { GET as categoriesList } from "@/app/api/categories/route";
import { GET as collectionsList } from "@/app/api/collections/route";
import { POST as cartPost, GET as cartGet } from "@/app/api/cart/route";
import { PATCH as cartPatch } from "@/app/api/cart/[itemId]/route";
import { POST as ordersPost } from "@/app/api/orders/route";

const ADMIN_COOKIE = `km_admin=${createAdminSessionToken()}`;

/**
 * `next/headers` cookies() требует scope запроса (при прямом вызове обработчика
 * его нет) — эмулируем in-memory jar. Логика роутов не меняется: мы проверяем
 * видимость черновиков, совместимость галереи и оформление заказов.
 */
const cookieJar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) => (cookieJar.has(name) ? { value: cookieJar.get(name)! } : undefined),
      set: (name: string, value: string) => cookieJar.set(name, value),
      delete: (name: string) => cookieJar.delete(name),
    }),
}));

beforeEach(() => {
  cookieJar.clear();
});

// Сервис заказов фейковый: оформление больше не пишет в БД сайта
let fakeOrders: FakeOrders | null = null;
let previousOrdersUrl: string | undefined;
beforeAll(async () => {
  fakeOrders = await startFakeOrders(() => ({
    status: 201,
    body: {
      order: { id: "vis-order", number: "КМ-900001", total: 20, createdAt: new Date().toISOString() },
    },
  }));
  previousOrdersUrl = process.env.ORDERS_URL;
  process.env.ORDERS_URL = fakeOrders.url;
});
afterAll(() => {
  fakeOrders?.close();
  if (previousOrdersUrl === undefined) delete process.env.ORDERS_URL;
  else process.env.ORDERS_URL = previousOrdersUrl;
});

type NextRequestInit = NonNullable<ConstructorParameters<typeof NextRequest>[1]>;

function request(url: string, init?: NextRequestInit): NextRequest {
  return new NextRequest(url, init);
}

async function createPublishedProduct(): Promise<number> {
  const { id: categoryId } = await ensureImportedCategory();
  const created = await db.product.create({
    data: {
      slug: `vis-pub-${Math.floor(Math.random() * 1e9)}`,
      name: "Опубликованный товар",
      description: "Текст товара",
      price: 10,
      image: "",
      stock: 25,
      status: "published",
      categoryId,
    },
    select: { id: true },
  });
  return created.id;
}

async function createCollection(): Promise<number> {
  const collection = await db.collection.create({
    data: { slug: `vis-coll-${Math.floor(Math.random() * 1e9)}`, name: "Витрина-коллекция", sort: 1 },
  });
  return collection.id;
}

describe("видимость черновиков (Этап 8b, Часть B)", () => {
  it("каталог /api/products: черновик не виден не-админу; админ (includeDrafts=1) — виден", async () => {
    const draftId = await createDraftProduct({ name: "Секретный черновик-каталог" });
    const asNonAdmin = await productsList(request("http://127.0.0.1:3000/api/products?sort=new"));
    const products: any[] = await asNonAdmin.json();
    expect(products.find((product) => product.id === draftId)).toBeUndefined();

    const asAdmin = await productsList(
      request("http://127.0.0.1:3000/api/products?sort=new&includeDrafts=1", {
        headers: { cookie: ADMIN_COOKIE },
      }),
    );
    const adminProducts: any[] = await asAdmin.json();
    expect(adminProducts.find((product) => product.id === draftId)).toBeDefined();
  });

  it("товар по id /api/products/[id]: черновик не виден не-админу (404); админ — 200", async () => {
    const draftId = await createDraftProduct({ name: "Секретный черновик-по-id" });
    const asNonAdmin = await productGet(request(`http://127.0.0.1:3000/api/products/${draftId}`), {
      params: Promise.resolve({ id: String(draftId) }),
    });
    expect(asNonAdmin.status).toBe(404);

    const asAdmin = await productGet(
      request(`http://127.0.0.1:3000/api/products/${draftId}?includeDrafts=1`, {
        headers: { cookie: ADMIN_COOKIE },
      }),
      { params: Promise.resolve({ id: String(draftId) }) },
    );
    expect(asAdmin.status).toBe(200);
  });

  it("категории /api/categories: «Импорт» скрыт не-админу; админ (includeDrafts) — виден", async () => {
    await createDraftProduct({ name: "Черновик для категорий" });
    const asNonAdmin = await categoriesList(request("http://127.0.0.1:3000/api/categories"));
    const categories: any[] = await asNonAdmin.json();
    expect(categories.find((category) => category.slug === "imported")).toBeUndefined();

    const asAdmin = await categoriesList(
      request("http://127.0.0.1:3000/api/categories?includeDrafts=1", { headers: { cookie: ADMIN_COOKIE } }),
    );
    const adminCategories: any[] = await asAdmin.json();
    expect(adminCategories.find((category) => category.slug === "imported")).toBeDefined();
  });

  it("коллекции /api/collections: счётчик продаж — 0 для витрины, 1 для админа с includeDrafts", async () => {
    const draftId = await createDraftProduct({ name: "Черновок в коллекции" });
    const collectionId = await createCollection();
    await db.productCollection.create({ data: { productId: draftId, collectionId } });

    const asNonAdmin = await collectionsList(request("http://127.0.0.1:3000/api/collections"));
    const collections: any[] = await asNonAdmin.json();
    const row = collections.find((item) => item.id === collectionId);
    expect(row).toBeDefined();
    expect(row.count).toBe(0);

    const asAdmin = await collectionsList(
      request("http://127.0.0.1:3000/api/collections?includeDrafts=1", { headers: { cookie: ADMIN_COOKIE } }),
    );
    const adminCollections: any[] = await asAdmin.json();
    expect(adminCollections.find((item) => item.id === collectionId).count).toBe(1);
  });

  it("корзина: черновик не добавляется (400); опубликованный — добавляется, изменяется количество, фигурирует в заказе", async () => {
    const draftId = await createDraftProduct({ name: "Черновик в корзине" });
    const draftRejected = await cartPost(
      request("http://127.0.0.1:3000/api/cart", { method: "POST", body: JSON.stringify({ productId: draftId }) }),
    );
    expect(draftRejected.status).toBe(400);

    const publishedId = await createPublishedProduct();
    const cartResponse = await cartPost(
      request("http://127.0.0.1:3000/api/cart", {
        method: "POST",
        body: JSON.stringify({ productId: publishedId, quantity: 1 }),
      }),
    );
    expect(cartResponse.status).toBeGreaterThanOrEqual(200);
    expect(cartResponse.status).toBeLessThan(300);
    const cartCookieValue = cookieJar.get("km_cart");
    expect(cartCookieValue).toBeDefined();

    const cartState = await cartGet();
    const cart: any = await cartState.json();
    const item = cart.items.find((row: { product: { id: number } }) => row.product.id === publishedId);
    expect(item).toBeDefined();
    const itemId = String(item.id);

    const patched = await cartPatch(
      request(`http://127.0.0.1:3000/api/cart/${itemId}`, {
        method: "PATCH",
        headers: { cookie: `km_cart=${cartCookieValue!}`, "content-type": "application/json" },
        body: JSON.stringify({ quantity: 2 }),
      }),
      { params: Promise.resolve({ itemId }) },
    );
    expect(patched.status).toBeGreaterThanOrEqual(200);
    expect(patched.status).toBeLessThan(300);

    // Первый заказ из корзины — позитивный путь.
    const orderResponse = await ordersPost(
      request("http://127.0.0.1:3000/api/orders", {
        method: "POST",
        headers: { cookie: `km_cart=${cartCookieValue!}`, "content-type": "application/json" },
        body: JSON.stringify({
          idempotencyKey: crypto.randomUUID(),
          customerName: "Иван",
          phone: "+79990000000",
          address: "Тестовая улица 1",
          delivery: "pickup",
          payment: "cash",
        }),
      }),
    );
    expect(orderResponse.status).toBe(201);

    // Черновик не продаётся: добавляем опубликованный товар, затем снимаем
    // с продажи — заказ — 409.
    const secondProductId = await createPublishedProduct();
    const cart2Response = await cartPost(
      request("http://127.0.0.1:3000/api/cart", {
        method: "POST",
        body: JSON.stringify({ productId: secondProductId, quantity: 1 }),
      }),
    );
    expect(cart2Response.status).toBeGreaterThanOrEqual(200);
    expect(cart2Response.status).toBeLessThan(300);
    const cookie2 = cookieJar.get("km_cart");
    expect(cookie2).toBeDefined();

    await db.product.update({ where: { id: secondProductId }, data: { status: "draft" } });
    const failedOrder = await ordersPost(
      request("http://127.0.0.1:3000/api/orders", {
        method: "POST",
        headers: { cookie: `km_cart=${cookie2!}`, "content-type": "application/json" },
        body: JSON.stringify({
          idempotencyKey: crypto.randomUUID(),
          customerName: "Иван",
          phone: "+79990000000",
          address: "Тестовая улица 1",
          delivery: "pickup",
          payment: "cash",
        }),
      }),
    );
    expect(failedOrder.status).toBe(409);
  });
});

describe("видимость — дополнительно (Этап 8b)", () => {
  it("видимость: корзина — PATCH черновика — 404 (корзина продажи — только published)", async () => {
    const publishedId = await createPublishedProduct();
    const cartResponse = await cartPost(
      request("http://127.0.0.1:3000/api/cart", {
        method: "POST",
        body: JSON.stringify({ productId: publishedId, quantity: 1 }),
      }),
    );
    expect(cartResponse.status).toBeGreaterThanOrEqual(200);
    expect(cartResponse.status).toBeLessThan(300);
    const cartCookieValue = cookieJar.get("km_cart");
    expect(cartCookieValue).toBeDefined();
    const cartState = await cartGet();
    const cart: any = await cartState.json();
    const item = cart.items.find((row: { product: { id: number } }) => row.product.id === publishedId);
    expect(item).toBeDefined();
    const itemId = String(item.id);
    // Товар снят с продажи (черновик) — позиция скрыта — PATCH → 404.
    await db.product.update({ where: { id: publishedId }, data: { status: "draft" } });
    const patched = await cartPatch(
      request(`http://127.0.0.1:3000/api/cart/${itemId}`, {
        method: "PATCH",
        headers: { cookie: `km_cart=${cartCookieValue!}`, "content-type": "application/json" },
        body: JSON.stringify({ quantity: 2 }),
      }),
      { params: Promise.resolve({ itemId }) },
    );
    expect(patched.status).toBe(404);
  });
});
