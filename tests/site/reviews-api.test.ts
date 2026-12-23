// Отзывы: только на купленный товар, один на товар, рейтинг пересчитывается.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { GET as ACCOUNT_GET, POST } from "@/app/api/account/reviews/route";
import { GET as PRODUCT_GET } from "@/app/api/products/[id]/reviews/route";
import { POST as VOTE } from "@/app/api/products/[id]/reviews/[reviewId]/vote/route";
import { POST as REPORT } from "@/app/api/products/[id]/reviews/[reviewId]/report/route";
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

function reviewParams(productId: number, reviewId: number) {
  return { params: Promise.resolve({ id: String(productId), reviewId: String(reviewId) }) };
}

function reviewsRequest(productId: number, cookie?: string) {
  return PRODUCT_GET(
    new NextRequest(`${ORIGIN}/api/products/${productId}/reviews`, {
      headers: cookie ? { cookie } : {},
    }),
    { params: Promise.resolve({ id: String(productId) }) },
  );
}

interface PublicReview {
  helpfulCount: number;
  notHelpfulCount: number;
  myVote: string | null;
  myReported: boolean;
}

async function publicReview(productId: number, cookie?: string): Promise<PublicReview> {
  const payload = (await (await reviewsRequest(productId, cookie)).json()) as {
    reviews: PublicReview[];
  };
  return payload.reviews[0];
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
        recommended: true,
      }),
    );
    expect(created.status).toBe(201);

    // Рейтинг товара пересчитан из отзывов
    const product = await db.product.findUnique({ where: { id: productId } });
    expect(product).toMatchObject({ rating: 4, reviewsCount: 1 });

    // Второй запрос не создаёт второй отзыв: он правит оценку (текст не стирается)
    expect(
      (
        await POST(
          jsonRequest("/api/account/reviews", "POST", cookie, {
            productId,
            rating: 5,
          }),
        )
      ).status,
    ).toBe(200);

    // Список в ЛК: товар больше не ждёт отзыва, отзыв на месте
    const account = (await (
      await ACCOUNT_GET(jsonRequest("/api/account/reviews", "GET", cookie))
    ).json()) as {
      pending: { id: number }[];
      reviews: { rating: number; recommended: boolean | null }[];
    };
    expect(account.pending).toHaveLength(0);
    expect(account.reviews).toEqual([
      expect.objectContaining({ rating: 5, recommended: true }),
    ]);

    // Публичный список на странице товара
    const publicResponse = await PRODUCT_GET(new NextRequest(`${ORIGIN}/api/products/${productId}/reviews`), {
      params: Promise.resolve({ id: String(productId) }),
    });
    const publicData = (await publicResponse.json()) as {
      summary: {
        rating: number;
        count: number;
        distribution: number[];
        recommendPercent: number;
        recommendCount: number;
      };
      reviews: { author: string; title: string }[];
    };
    expect(publicData.summary).toEqual({
      rating: 5,
      count: 1,
      distribution: [0, 0, 0, 0, 1],
      recommendPercent: 100,
      recommendCount: 1,
    });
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

describe("оценка и жалоба на отзыв", () => {
  it("вошедший: один голос без изменения, счётчики и жалоба", async () => {
    const { cookie, userId } = await sessionCookie();
    const productId = await createProduct();
    markPurchased(userId, productId);
    const created = await POST(
      jsonRequest("/api/account/reviews", "POST", cookie, {
        productId,
        rating: 5,
        text: "Полезный отзыв",
      }),
    );
    const reviewId = ((await created.json()) as { review: { id: number } }).review.id;

    expect(await publicReview(productId)).toMatchObject({
      helpfulCount: 0,
      notHelpfulCount: 0,
      myVote: null,
      myReported: false,
    });

    expect(
      (
        await VOTE(
          jsonRequest(`/api/products/${productId}/reviews/${reviewId}/vote`, "POST", cookie, {
            helpful: true,
          }),
          reviewParams(productId, reviewId),
        )
      ).status,
    ).toBe(201);

    // Повтор (даже с противоположным значением) отклоняется: editing нет
    const repeat = await VOTE(
      jsonRequest(`/api/products/${productId}/reviews/${reviewId}/vote`, "POST", cookie, {
        helpful: false,
      }),
      reviewParams(productId, reviewId),
    );
    expect(repeat.status).toBe(409);
    expect(await repeat.json()).toMatchObject({ myVote: "helpful" });

    expect(await publicReview(productId, cookie)).toMatchObject({
      helpfulCount: 1,
      notHelpfulCount: 0,
      myVote: "helpful",
    });

    expect(
      (
        await REPORT(
          jsonRequest(`/api/products/${productId}/reviews/${reviewId}/report`, "POST", cookie, {
            reason: "spam",
          }),
          reviewParams(productId, reviewId),
        )
      ).status,
    ).toBe(201);
    expect(
      (
        await REPORT(
          jsonRequest(`/api/products/${productId}/reviews/${reviewId}/report`, "POST", cookie, {
            reason: "offensive",
          }),
          reviewParams(productId, reviewId),
        )
      ).status,
    ).toBe(409);
    expect(await publicReview(productId, cookie)).toMatchObject({ myReported: true });
  });

  it("гость: голос один раз, анонимная cookie переиспользуется", async () => {
    const { cookie, userId } = await sessionCookie();
    const productId = await createProduct();
    markPurchased(userId, productId);
    const created = await POST(
      jsonRequest("/api/account/reviews", "POST", cookie, {
        productId,
        rating: 4,
        text: "Отзыв для гостя",
      }),
    );
    const reviewId = ((await created.json()) as { review: { id: number } }).review.id;

    const guestRequest = () =>
      new NextRequest(`${ORIGIN}/api/products/${productId}/reviews/${reviewId}/vote`, {
        method: "POST",
        headers: { origin: ORIGIN, host: "localhost:3000", "content-type": "application/json" },
        body: JSON.stringify({ helpful: false }),
      });

    const first = await VOTE(guestRequest(), reviewParams(productId, reviewId));
    expect(first.status).toBe(201);
    const voter =
      first.headers.get("set-cookie")?.match(/km_voter=([^;]+)/)?.[1] ?? "";
    expect(voter).not.toBe("");

    const second = await VOTE(
      new NextRequest(`${ORIGIN}/api/products/${productId}/reviews/${reviewId}/vote`, {
        method: "POST",
        headers: {
          origin: ORIGIN,
          host: "localhost:3000",
          "content-type": "application/json",
          cookie: `km_voter=${voter}`,
        },
        body: JSON.stringify({ helpful: true }),
      }),
      reviewParams(productId, reviewId),
    );
    expect(second.status).toBe(409);
    expect(await publicReview(productId, `km_voter=${voter}`)).toMatchObject({
      helpfulCount: 0,
      notHelpfulCount: 1,
      myVote: "not_helpful",
    });
  });

  it("без Origin → 403, чужой отзыв → 404", async () => {
    const { cookie, userId } = await sessionCookie();
    expect(
      (
        await VOTE(
          new NextRequest(`${ORIGIN}/api/products/1/reviews/1/vote`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ helpful: true }),
          }),
          reviewParams(1, 1),
        )
      ).status,
    ).toBe(403);

    const productId = await createProduct();
    const otherProductId = await createProduct();
    markPurchased(userId, productId);
    const created = await POST(
      jsonRequest("/api/account/reviews", "POST", cookie, {
        productId,
        rating: 3,
        text: "Отзыв другого товара",
      }),
    );
    const reviewId = ((await created.json()) as { review: { id: number } }).review.id;
    expect(
      (
        await VOTE(
          jsonRequest(`/api/products/${otherProductId}/reviews/${reviewId}/vote`, "POST", cookie, {
            helpful: true,
          }),
          reviewParams(otherProductId, reviewId),
        )
      ).status,
    ).toBe(404);
  });
});
