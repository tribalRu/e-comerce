// Отзывы: только на купленный товар, один на товар, рейтинг пересчитывается.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { GET as ACCOUNT_GET, POST } from "@/app/api/account/reviews/route";
import { GET as PRODUCT_GET } from "@/app/api/products/[id]/reviews/route";
import { startFakeOrders, type FakeOrders } from "./helpers/fake-orders";

const ORIGIN = "http://localhost:3000";
const createdEmails: string[] = [];
const productIds: number[] = [];
const categoryIds: number[] = [];
// Купленные товары по userId: отвечает фейковый сервис заказов
const purchases = new Map<string, number[]>();
let fake: FakeOrders | null = null;
let previousOrdersUrl: string | undefined;

beforeAll(async () => {
  fake = await startFakeOrders((request) => {
    const url = new URL(request.path, "http://localhost");
    if (url.pathname === "/api/internal/orders/purchased") {
      return { body: { productIds: purchases.get(url.searchParams.get("userId") ?? "") ?? [] } };
    }
    return { status: 404, body: { error: "not found" } };
  });
  previousOrdersUrl = process.env.ORDERS_URL;
  process.env.ORDERS_URL = fake.url;
});

async function sessionCookie(): Promise<{ cookie: string; userId: string }> {
  const email = `reviews-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  createdEmails.push(email);
  const signUp = await auth.api.signUpEmail({
    body: { email, password: "Reviews-Doll-2026", name: "Отзывы" },
  });
  await db.user.update({ where: { email }, data: { emailVerified: true } });
  const result = await auth.api.signInEmail({
    body: { email, password: "Reviews-Doll-2026" },
    returnHeaders: true,
  });
  return {
    cookie: result.headers.get("set-cookie")?.split(";")[0] ?? "",
    userId: signUp.user.id,
  };
}

async function createProduct(): Promise<number> {
  const category = await db.category.create({
    data: { slug: `reviews-cat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, name: "Отзывы" },
  });
  categoryIds.push(category.id);
  const product = await db.product.create({
    data: {
      slug: `reviews-product-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: "Товар отзывов",
      description: "",
      price: 100,
      image: "",
      status: "published",
      categoryId: category.id,
    },
  });
  productIds.push(product.id);
  return product.id;
}

// Покупка товара: заказы живут в отдельном сервисе, его и эмулируем
function markPurchased(userId: string, productId: number): void {
  purchases.set(userId, [...(purchases.get(userId) ?? []), productId]);
}

function jsonRequest(path: string, method: string, cookie: string, body?: unknown) {
  return new NextRequest(`${ORIGIN}${path}`, {
    method,
    headers: {
      cookie,
      origin: ORIGIN,
      host: "localhost:3000",
      "content-type": "application/json",
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

async function userIdByCookie(cookie: string): Promise<string> {
  const session = await db.session.findFirst({
    where: { token: decodeURIComponent(cookie.split("=")[1] ?? "").split(".")[0] },
    select: { userId: true },
  });
  if (!session) throw new Error("session not found");
  return session.userId;
}

afterAll(async () => {
  fake?.close();
  if (previousOrdersUrl === undefined) delete process.env.ORDERS_URL;
  else process.env.ORDERS_URL = previousOrdersUrl;
  await db.user.deleteMany({ where: { email: { in: createdEmails } } });
  await db.product.deleteMany({ where: { id: { in: productIds } } });
  await db.category.deleteMany({ where: { id: { in: categoryIds } } });
});

describe("/api/account/reviews", () => {
  it("без сессии → 401", async () => {
    expect((await ACCOUNT_GET(new NextRequest(`${ORIGIN}/api/account/reviews`))).status).toBe(401);
  });

  it("отзыв только на купленный товар", async () => {
    const { cookie } = await sessionCookie();
    const productId = await createProduct();
    const response = await POST(
      jsonRequest("/api/account/reviews", "POST", cookie, {
        productId,
        rating: 5,
        text: "Отличная кукла, ребёнок доволен",
      }),
    );
    expect(response.status).toBe(403);
  });

  it("создание, дубль, рейтинг товара и чтение", async () => {
    const { cookie, userId } = await sessionCookie();
    const productId = await createProduct();
    markPurchased(userId, productId);

    const created = await POST(
      jsonRequest("/api/account/reviews", "POST", cookie, {
        productId,
        rating: 4,
        title: "Хорошая кукла",
        text: "Отличная кукла, ребёнок доволен",
        photos: [],
      }),
    );
    expect(created.status).toBe(201);

    // Рейтинг товара пересчитан из отзывов
    const product = await db.product.findUnique({ where: { id: productId } });
    expect(product).toMatchObject({ rating: 4, reviewsCount: 1 });

    // Второй отзыв на тот же товар нельзя
    expect(
      (
        await POST(
          jsonRequest("/api/account/reviews", "POST", cookie, {
            productId,
            rating: 5,
            text: "Ещё один отзыв на тот же товар",
          }),
        )
      ).status,
    ).toBe(409);

    // Список в ЛК: товар больше не ждёт отзыва, отзыв на месте
    const account = (await (
      await ACCOUNT_GET(jsonRequest("/api/account/reviews", "GET", cookie))
    ).json()) as { pending: { id: number }[]; reviews: { rating: number }[] };
    expect(account.pending).toHaveLength(0);
    expect(account.reviews).toEqual([expect.objectContaining({ rating: 4 })]);

    // Публичный список на странице товара
    const publicResponse = await PRODUCT_GET(new NextRequest(`${ORIGIN}/api/products/${productId}/reviews`), {
      params: Promise.resolve({ id: String(productId) }),
    });
    const publicData = (await publicResponse.json()) as {
      summary: { rating: number; count: number };
      reviews: { author: string; title: string }[];
    };
    expect(publicData.summary).toEqual({ rating: 4, count: 1 });
    expect(publicData.reviews[0]).toMatchObject({ author: "Отзывы", title: "Хорошая кукла" });
  });

  it("невалидные оценка и фото → 400", async () => {
    const { cookie, userId } = await sessionCookie();
    const productId = await createProduct();
    markPurchased(userId, productId);

    expect(
      (
        await POST(
          jsonRequest("/api/account/reviews", "POST", cookie, {
            productId,
            rating: 6,
            text: "Оценка вне диапазона 1-5",
          }),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await POST(
          jsonRequest("/api/account/reviews", "POST", cookie, {
            productId,
            rating: 5,
            text: "Внешнее фото не принимаем",
            photos: ["https://evil.example/photo.jpg"],
          }),
        )
      ).status,
    ).toBe(400);
  });
});
