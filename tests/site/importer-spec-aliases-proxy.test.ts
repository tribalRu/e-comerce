import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { createAdminSessionToken } from "@/lib/admin-auth";
import {
  GET as aliasesList,
  POST as aliasesPost,
} from "@/app/api/importer/spec-aliases/route";
import {
  DELETE as aliasDelete,
  PUT as aliasPut,
} from "@/app/api/importer/spec-aliases/[id]/route";
import { FakeImporter } from "./helpers/fake-importer";

const ADMIN_COOKIE = `km_admin=${createAdminSessionToken()}`;
const ORIGIN_HEADERS = { origin: "http://localhost:3000", host: "localhost:3000" };
const originalImporterUrl = process.env.IMPORTER_URL;

async function startFake(): Promise<FakeImporter> {
  const fake = await FakeImporter.start();
  process.env.IMPORTER_URL = fake.url;
  return fake;
}

describe("прокси /api/importer/spec-aliases", () => {
  let fake: FakeImporter;

  afterEach(async () => {
    process.env.IMPORTER_URL = originalImporterUrl;
    if (fake) await fake.stopAndRestart();
  });

  describe("GET /api/importer/spec-aliases", () => {
    it("без админской cookie → 401", async () => {
      fake = await startFake();
      const response = await aliasesList(
        new NextRequest("http://localhost:3000/api/importer/spec-aliases"),
      );
      expect(response.status).toBe(401);
      expect(fake.getCalls()).toHaveLength(0);
    });

    it("с cookie → 200, items проксированы", async () => {
      fake = await startFake();
      const response = await aliasesList(
        new NextRequest("http://localhost:3000/api/importer/spec-aliases", {
          headers: { cookie: ADMIN_COOKIE },
        }),
      );
      expect(response.status).toBe(200);
      const body: any = await response.json();
      expect(Array.isArray(body.items)).toBe(true);
      expect(body.items[0].field).toBe("dollType");
      expect(body.items[0].enValue).toBe("Fashion Doll");
      expect(body.items[0].ruValue).toBe("Кукла моды");

      const calls = fake.getCalls();
      expect(calls).toHaveLength(1);
      expect(calls[0].method).toBe("GET");
      expect(calls[0].path).toBe("/api/spec-aliases");
    });
  });

  describe("POST /api/importer/spec-aliases", () => {
    it("без Origin → 403 (CSRF)", async () => {
      fake = await startFake();
      const response = await aliasesPost(
        new NextRequest("http://localhost:3000/api/importer/spec-aliases", {
          method: "POST",
          headers: { cookie: ADMIN_COOKIE, "content-type": "application/json" },
          body: JSON.stringify({ field: "dollType", enValue: "Baby Doll", ruValue: "Кукла-малыш" }),
        }),
      );
      expect(response.status).toBe(403);
      expect(fake.getCalls()).toHaveLength(0);
    });

    it("с Origin и cookie → 201, тело проксировано", async () => {
      fake = await startFake();
      const response = await aliasesPost(
        new NextRequest("http://localhost:3000/api/importer/spec-aliases", {
          method: "POST",
          headers: { ...ORIGIN_HEADERS, cookie: ADMIN_COOKIE, "content-type": "application/json" },
          body: JSON.stringify({ field: "dollType", enValue: "Baby Doll", ruValue: "Кукла-малыш" }),
        }),
      );
      expect(response.status).toBe(201);
      const body: any = await response.json();
      expect(body.item.field).toBe("dollType");
      expect(body.item.enValue).toBe("Baby Doll");

      const calls = fake.getCalls();
      expect(calls).toHaveLength(1);
      expect(calls[0].method).toBe("POST");
      expect(calls[0].path).toBe("/api/spec-aliases");
      expect(JSON.parse(calls[0].body).ruValue).toBe("Кукла-малыш");
    });
  });

  describe("PUT /api/importer/spec-aliases/[id]", () => {
    it("с Origin и cookie → 200, тело проксировано", async () => {
      fake = await startFake();
      const response = await aliasPut(
        new NextRequest("http://localhost:3000/api/importer/spec-aliases/1", {
          method: "PUT",
          headers: { ...ORIGIN_HEADERS, cookie: ADMIN_COOKIE, "content-type": "application/json" },
          body: JSON.stringify({ enValue: "Fashion Doll 2", ruValue: "Кукла моды" }),
        }),
        { params: Promise.resolve({ id: "1" }) },
      );
      expect(response.status).toBe(200);
      const body: any = await response.json();
      expect(body.item.id).toBe(1);

      const calls = fake.getCalls();
      expect(calls).toHaveLength(1);
      expect(calls[0].method).toBe("PUT");
      expect(calls[0].path).toBe("/api/spec-aliases/1");
      expect(JSON.parse(calls[0].body).enValue).toBe("Fashion Doll 2");
    });

    it("нечисловой id → 400 без обращения к importer", async () => {
      fake = await startFake();
      const response = await aliasPut(
        new NextRequest("http://localhost:3000/api/importer/spec-aliases/abc", {
          method: "PUT",
          headers: { ...ORIGIN_HEADERS, cookie: ADMIN_COOKIE, "content-type": "application/json" },
          body: JSON.stringify({ enValue: "x" }),
        }),
        { params: Promise.resolve({ id: "abc" }) },
      );
      expect(response.status).toBe(400);
      expect(fake.getCalls()).toHaveLength(0);
    });
  });

  describe("DELETE /api/importer/spec-aliases/[id]", () => {
    it("с Origin и cookie → 204 без тела", async () => {
      fake = await startFake();
      const response = await aliasDelete(
        new NextRequest("http://localhost:3000/api/importer/spec-aliases/1", {
          method: "DELETE",
          headers: { ...ORIGIN_HEADERS, cookie: ADMIN_COOKIE },
        }),
        { params: Promise.resolve({ id: "1" }) },
      );
      expect(response.status).toBe(204);
      expect(await response.text()).toBe("");

      const calls = fake.getCalls();
      expect(calls).toHaveLength(1);
      expect(calls[0].method).toBe("DELETE");
      expect(calls[0].path).toBe("/api/spec-aliases/1");
      expect(calls[0].body).toBe("");
    });

    it("без cookie → 401", async () => {
      fake = await startFake();
      const response = await aliasDelete(
        new NextRequest("http://localhost:3000/api/importer/spec-aliases/1", {
          method: "DELETE",
          headers: { ...ORIGIN_HEADERS },
        }),
        { params: Promise.resolve({ id: "1" }) },
      );
      expect(response.status).toBe(401);
      expect(fake.getCalls()).toHaveLength(0);
    });

    it("неположительный и небезопасный id → 400 без обращения к importer", async () => {
      fake = await startFake();
      for (const id of ["0", "99999999999999999999"]) {
        const response = await aliasDelete(
          new NextRequest(`http://localhost:3000/api/importer/spec-aliases/${id}`, {
            method: "DELETE",
            headers: { ...ORIGIN_HEADERS, cookie: ADMIN_COOKIE },
          }),
          { params: Promise.resolve({ id }) },
        );
        expect(response.status).toBe(400);
      }
      expect(fake.getCalls()).toHaveLength(0);
    });
  });
});
