import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { env } from "../../src/lib/env";
import { db } from "../../src/lib/db";
import { FakeSite } from "./helpers/fake-site";
import { signedRequest } from "./helpers/signed-request";
import {
  GET as aliasesList,
  POST as aliasCreate,
} from "../../src/app/api/spec-aliases/route";
import {
  PUT as aliasUpdate,
  DELETE as aliasDelete,
} from "../../src/app/api/spec-aliases/[id]/route";

/**
 * API importer'а — /api/spec-aliases (Task 3): ручной словарь EN→RU.
 *
 * Проверяется контракт: подпись HMAC, валидация поля и RU-значения по
 * справочнику характеристик сайта, 409 на дубле и 503, когда сайт недоступен.
 */

const CLOSED_SITE_URL = "http://127.0.0.1:41998";

const VALID_ALIAS = {
  field: "dollType",
  enValue: "Fashion Doll",
  ruValue: "Кукла моды",
};

describe("API importer'а — /api/spec-aliases", () => {
  let site: FakeSite;
  const originalSiteUrl = env.SITE_INTERNAL_URL;

  beforeAll(async () => {
    site = await FakeSite.start();
    (env as unknown as { SITE_INTERNAL_URL: string }).SITE_INTERNAL_URL = site.url;
  });

  afterAll(async () => {
    (env as unknown as { SITE_INTERNAL_URL: string }).SITE_INTERNAL_URL = originalSiteUrl;
    await site.close();
  });

  beforeEach(async () => {
    await db.specAlias.deleteMany();
  });

  it("без подписи → 401", async () => {
    const response = await aliasesList(
      new Request("http://127.0.0.1:4000/api/spec-aliases", { method: "GET" }),
    );

    expect(response.status).toBe(401);
  });

  it("создание валидного алиаса → 201", async () => {
    const response = await aliasCreate(
      signedRequest("POST", "/api/spec-aliases", VALID_ALIAS),
    );

    expect(response.status).toBe(201);
    const body = (await response.json()) as {
      item: { id: number; field: string; enValue: string; ruValue: string };
    };
    expect(typeof body.item.id).toBe("number");
    expect(body.item).toMatchObject({
      field: "dollType",
      enValue: "Fashion Doll",
      ruValue: "Кукла моды",
    });
  });

  it("ruValue не из справочника → 400", async () => {
    const response = await aliasCreate(
      signedRequest("POST", "/api/spec-aliases", {
        ...VALID_ALIAS,
        ruValue: "Нет такого",
      }),
    );

    expect(response.status).toBe(400);
    expect(await db.specAlias.count()).toBe(0);
  });

  it("неизвестное поле → 400", async () => {
    const response = await aliasCreate(
      signedRequest("POST", "/api/spec-aliases", {
        ...VALID_ALIAS,
        field: "unknownField",
      }),
    );

    expect(response.status).toBe(400);
    expect(await db.specAlias.count()).toBe(0);
  });

  it("дубль → 409", async () => {
    const first = await aliasCreate(
      signedRequest("POST", "/api/spec-aliases", VALID_ALIAS),
    );
    expect(first.status).toBe(201);

    const second = await aliasCreate(
      signedRequest("POST", "/api/spec-aliases", VALID_ALIAS),
    );

    expect(second.status).toBe(409);
    expect(await db.specAlias.count()).toBe(1);
  });

  it("список → 200, items содержит созданный алиас", async () => {
    await aliasCreate(signedRequest("POST", "/api/spec-aliases", VALID_ALIAS));

    const response = await aliasesList(signedRequest("GET", "/api/spec-aliases"));

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      items: Array<{
        id: number;
        field: string;
        enValue: string;
        ruValue: string;
        createdAt: string;
        updatedAt: string;
      }>;
    };
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject(VALID_ALIAS);
    expect(typeof body.items[0].createdAt).toBe("string");
    expect(typeof body.items[0].updatedAt).toBe("string");
  });

  it("изменение → 200", async () => {
    const created = await aliasCreate(
      signedRequest("POST", "/api/spec-aliases", VALID_ALIAS),
    );
    const body = (await created.json()) as { item: { id: number } };

    const response = await aliasUpdate(
      signedRequest("PUT", `/api/spec-aliases/${body.item.id}`, {
        ruValue: "Кукла-малыш",
      }),
      { params: Promise.resolve({ id: String(body.item.id) }) },
    );

    expect(response.status).toBe(200);
    const updated = (await response.json()) as {
      item: { id: number; ruValue: string };
    };
    expect(updated.item.id).toBe(body.item.id);
    expect(updated.item.ruValue).toBe("Кукла-малыш");
  });

  it("удаление → 204", async () => {
    const created = await aliasCreate(
      signedRequest("POST", "/api/spec-aliases", VALID_ALIAS),
    );
    const body = (await created.json()) as { item: { id: number } };

    const response = await aliasDelete(
      signedRequest("DELETE", `/api/spec-aliases/${body.item.id}`),
      { params: Promise.resolve({ id: String(body.item.id) }) },
    );

    expect(response.status).toBe(204);
    expect(await db.specAlias.count()).toBe(0);
  });

  it("удаление несуществующего → 404", async () => {
    const response = await aliasDelete(
      signedRequest("DELETE", "/api/spec-aliases/424242"),
      { params: Promise.resolve({ id: "424242" }) },
    );

    expect(response.status).toBe(404);
  });

  it("словарь недоступен → 503, запись не создана", async () => {
    (env as unknown as { SITE_INTERNAL_URL: string }).SITE_INTERNAL_URL = CLOSED_SITE_URL;
    try {
      const response = await aliasCreate(
        signedRequest("POST", "/api/spec-aliases", VALID_ALIAS),
      );

      expect(response.status).toBe(503);
      expect(await db.specAlias.count()).toBe(0);
    } finally {
      (env as unknown as { SITE_INTERNAL_URL: string }).SITE_INTERNAL_URL = site.url;
    }
  });
});
