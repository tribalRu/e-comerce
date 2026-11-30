// Контрактные тесты PUT /api/spec-options/[id] — переименование значения, на
// которое ссылается ручной алиас importer'а, должно блокироваться (409),
// иначе алиас останется сиротой.

import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { createAdminSessionToken, ADMIN_COOKIE } from "@/lib/admin-auth";
import { PUT } from "@/app/api/spec-options/[id]/route";
import { FakeImporter } from "./helpers/fake-importer";

const ADMIN = `${ADMIN_COOKIE}=${createAdminSessionToken()}`;
const ORIGIN_HEADERS = { origin: "http://localhost:3000", host: "localhost:3000" };
const originalImporterUrl = process.env.IMPORTER_URL;

let fake: FakeImporter | null = null;

async function startFake(): Promise<FakeImporter> {
  fake = await FakeImporter.start();
  process.env.IMPORTER_URL = fake.url;
  return fake;
}

async function renameOption(id: number, value: string): Promise<Response> {
  return PUT(
    new NextRequest(`http://localhost:3000/api/spec-options/${id}`, {
      method: "PUT",
      headers: { ...ORIGIN_HEADERS, cookie: ADMIN },
      body: JSON.stringify({ value }),
    }),
    { params: Promise.resolve({ id: String(id) }) },
  );
}

/** Значение, на которое ссылается алиас фейкового importer'а (dollType/Кукла моды). */
async function aliasTargetId(): Promise<number> {
  const row = await db.specOption.upsert({
    where: {
      field_parentField_parentValue_value: {
        field: "dollType",
        parentField: "",
        parentValue: "",
        value: "Кукла моды",
      },
    },
    create: { field: "dollType", value: "Кукла моды", parentField: "", parentValue: "", sort: 0 },
    update: {},
    select: { id: true },
  });
  return row.id;
}

afterEach(async () => {
  process.env.IMPORTER_URL = originalImporterUrl;
  if (fake) {
    await fake.stopAndRestart();
    fake = null;
  }
});

describe("PUT /api/spec-options/[id]", () => {
  it("переименование значения, занятого алиасом → 409, значение не изменено", async () => {
    await startFake();
    const id = await aliasTargetId();
    const response = await renameOption(id, "Кукла моды 2026");
    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.error).toContain("Кукла моды");
    const row = await db.specOption.findUnique({ where: { id } });
    expect(row?.value).toBe("Кукла моды");
  });

  it("переименование значения без алиаса → 200, значение изменено", async () => {
    const importer = await startFake();
    importer.setSpecAliases([{ field: "dollType", ruValue: "Кукла моды" }]);
    const created = await db.specOption.create({
      data: { field: "dollType", value: "Кукла тестовая", parentField: "", parentValue: "", sort: 0 },
      select: { id: true },
    });
    const response = await renameOption(created.id, "Кукла переименованная свободная");
    expect(response.status).toBe(200);
    const row = await db.specOption.findUnique({ where: { id: created.id } });
    expect(row?.value).toBe("Кукла переименованная свободная");
  });

  it("переименование без изменения значения → 200 даже при наличии алиаса", async () => {
    await startFake();
    const id = await aliasTargetId();
    const response = await renameOption(id, "Кукла моды");
    expect(response.status).toBe(200);
  });

  it("importer недоступен → 503, значение не изменено", async () => {
    process.env.IMPORTER_URL = "http://127.0.0.1:41999";
    const created = await db.specOption.create({
      data: {
        field: "dollType",
        value: "Кукла без импортера при переименовании",
        parentField: "",
        parentValue: "",
        sort: 0,
      },
      select: { id: true },
    });
    const response = await renameOption(created.id, "Кукла переименованная при сбое импортера");
    expect(response.status).toBe(503);
    const row = await db.specOption.findUnique({ where: { id: created.id } });
    expect(row?.value).toBe("Кукла без импортера при переименовании");
  });
});
