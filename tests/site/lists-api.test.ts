// Списки в аккаунте: 401 без входа и работа с сессией Better Auth.

import { afterAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { DELETE, GET, POST } from "@/app/api/lists/route";
import { POST as SYNC } from "@/app/api/lists/sync/route";

const ORIGIN = "http://localhost:3000";
const createdEmails: string[] = [];
let productId = 0;

async function sessionCookie(): Promise<string> {
  const email = `lists-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  createdEmails.push(email);
  await auth.api.signUpEmail({ body: { email, password: "Lists-Doll-2026", name: "Списки" } });
  // requireEmailVerification: в тестах подтверждаем почту напрямую в БД
  await db.user.update({ where: { email }, data: { emailVerified: true } });
  const result = await auth.api.signInEmail({
    body: { email, password: "Lists-Doll-2026" },
    returnHeaders: true,
  });
  const cookie = result.headers.get("set-cookie")?.split(";")[0] ?? "";
  expect(cookie).toContain("session_token");
  return cookie;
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

async function ensureProduct(): Promise<number> {
  if (productId > 0) return productId;
  const category = await db.category.create({
    data: { slug: `lists-cat-${Date.now()}`, name: "Списки" },
  });
  const product = await db.product.create({
    data: {
      slug: `lists-product-${Date.now()}`,
      name: "Товар списков",
      description: "",
      price: 100,
      image: "",
      status: "published",
      categoryId: category.id,
    },
  });
  productId = product.id;
  return productId;
}

afterAll(async () => {
  await db.user.deleteMany({ where: { email: { in: createdEmails } } });
  if (productId > 0) await db.product.delete({ where: { id: productId } });
});

describe("/api/lists", () => {
  it("без сессии → 401", async () => {
    const response = await GET(new NextRequest(`${ORIGIN}/api/lists`));
    expect(response.status).toBe(401);
  });

  it("добавление, чтение и удаление с сессией", async () => {
    const cookie = await sessionCookie();
    const id = await ensureProduct();

    const added = await POST(jsonRequest("/api/lists", "POST", cookie, { kind: "favorite", productId: id }));
    expect(added.status).toBe(200);
    // повтор идемпотентен
    expect((await POST(jsonRequest("/api/lists", "POST", cookie, { kind: "favorite", productId: id }))).status).toBe(200);

    const list = (await (await GET(jsonRequest("/api/lists", "GET", cookie))).json()) as {
      items: { kind: string; productId: number }[];
    };
    expect(list.items).toEqual([expect.objectContaining({ kind: "favorite", productId: id })]);

    const removed = await DELETE(jsonRequest("/api/lists", "DELETE", cookie, { kind: "favorite", productId: id }));
    expect(removed.status).toBe(200);
    const after = (await (await GET(jsonRequest("/api/lists", "GET", cookie))).json()) as { items: unknown[] };
    expect(after.items).toHaveLength(0);
  });

  it("sync п��реносит локальные записи и объединяет по productId", async () => {
    const cookie = await sessionCookie();
    const id = await ensureProduct();

    const response = await SYNC(
      jsonRequest("/api/lists/sync", "POST", cookie, {
        entries: [
          { kind: "later", productId: id, addedAt: "2026-12-01T10:00:00.000Z" },
          { kind: "later", productId: id, addedAt: "2026-12-02T10:00:00.000Z" },
        ],
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { items: { kind: string; productId: number }[] };
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({ kind: "later", productId: id });
  });

  it("sync пропускает товар, которого больше нет", async () => {
    const cookie = await sessionCookie();
    const id = await ensureProduct();

    const response = await SYNC(
      jsonRequest("/api/lists/sync", "POST", cookie, {
        entries: [
          { kind: "favorite", productId: 999999999 },
          { kind: "favorite", productId: id },
        ],
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { items: { kind: string; productId: number }[] };
    expect(body.items).toEqual([expect.objectContaining({ kind: "favorite", productId: id })]);
  });

  it("мутация с чужим Origin → 403", async () => {
    const cookie = await sessionCookie();
    const id = await ensureProduct();
    const request = new NextRequest(`${ORIGIN}/api/lists`, {
      method: "POST",
      headers: { cookie, origin: "http://evil.example", host: "localhost:3000", "content-type": "application/json" },
      body: JSON.stringify({ kind: "favorite", productId: id }),
    });
    expect((await POST(request)).status).toBe(403);
  });
});
