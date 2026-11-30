// Контрактные тесты DELETE /api/spec-options/[id] — удаление значения, на
// которое ссылается ручной алиас importer'а, должно блокироваться (409).

import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { createAdminSessionToken, ADMIN_COOKIE } from "@/lib/admin-auth";
import { DELETE } from "@/app/api/spec-options/[id]/route";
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

async function deleteOption(id: number, withAdmin = true): Promise<Response> {
  return DELETE(
    new NextRequest(`http://localhost:3000/api/spec-options/${id}`, {
      method: "DELETE",
      headers: withAdmin ? { ...ORIGIN_HEADERS, cookie: ADMIN } : { ...ORIGIN_HEADERS },
    }),
    { params: Promise.resolve({ id: String(id) }) },
  );
}

async function createOption(value: string, field = "dollType"): Promise<number> {
  const created = await db.specOption.create({
    data: { field, value, parentField: "", parentValue: "", sort: 0 },
    select: { id: true },
  });
  return created.id;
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

describe("DELETE /api/spec-options/[id]", () => {
  it("без админской cookie → 401", async () => {
    await startFake();
    const id = await createOption("Кукла без сессии");
    const response = await deleteOption(id, false);
    expect(response.status).toBe(401);
  });

  it("несуществующий id → 404", async () => {
    await startFake();
    const response = await deleteOption(999999);
    expect(response.status).toBe(404);
  });

  it("значение, на которое ссылается алиас → 409", async () => {
    await startFake();
    const id = await aliasTargetId();
    const response = await deleteOption(id);
    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.error).toContain("Кукла моды");
    expect(body.error).toContain("1");
    // Значение осталось на месте
    expect(await db.specOption.findUnique({ where: { id } })).not.toBeNull();
  });

  it("значение без алиаса → 200, строка удалена", async () => {
    await startFake();
    const id = await createOption("Кукла тестовая");
    const response = await deleteOption(id);
    expect(response.status).toBe(200);
    expect(await db.specOption.findUnique({ where: { id } })).toBeNull();
  });

  it("родитель, у которого алиас на зависимом варианте → 409, ничего не удалено", async () => {
    const importer = await startFake();
    // Алиас ссылается на дочернее значение hairType/Прямые, а не на сам родитель.
    importer.setSpecAliases([{ field: "hairType", ruValue: "Прямые" }]);

    const parent = await db.specOption.create({
      data: { field: "hairLength", value: "Короткие", parentField: "", parentValue: "", sort: 0 },
      select: { id: true },
    });
    const child = await db.specOption.create({
      data: {
        field: "hairType",
        value: "Прямые",
        parentField: "hairLength",
        parentValue: "Короткие",
        sort: 0,
      },
      select: { id: true },
    });

    const response = await deleteOption(parent.id);
    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.error).toContain("Прямые");
    // Ни родитель, ни зависимый вариант не удалены
    expect(await db.specOption.findUnique({ where: { id: parent.id } })).not.toBeNull();
    expect(await db.specOption.findUnique({ where: { id: child.id } })).not.toBeNull();
  });

  it("importer недоступен → 503, значение не удалено", async () => {
    // Порт из tests/setup.ts — фейковый importer там не поднят
    process.env.IMPORTER_URL = "http://127.0.0.1:41999";
    const id = await createOption("Кукла без импортера");
    const response = await deleteOption(id);
    expect(response.status).toBe(503);
    expect(await db.specOption.findUnique({ where: { id } })).not.toBeNull();
  });
});
