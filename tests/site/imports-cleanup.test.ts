// Контракт прокси ретеншна: DELETE /api/importer/imports — только админ;
// без cookie 401, с cookie запрос уходит в importer (в тестах он недоступен → 503).

import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { createAdminSessionToken, ADMIN_COOKIE } from "@/lib/admin-auth";
import { DELETE as deleteImports } from "@/app/api/importer/imports/route";

const ADMIN = `${ADMIN_COOKIE}=${createAdminSessionToken()}`;

describe("DELETE /api/importer/imports", () => {
  it("без Origin → 403 (CSRF-гвард раньше авторизации)", async () => {
    const response = await deleteImports(
      new NextRequest("http://localhost:3000/api/importer/imports", { method: "DELETE" }),
    );
    expect(response.status).toBe(403);
  });

  it("с Origin, но без админской cookie → 401", async () => {
    const response = await deleteImports(
      new NextRequest("http://localhost:3000/api/importer/imports", {
        method: "DELETE",
        headers: { origin: "http://localhost:3000", host: "localhost:3000" },
      }),
    );
    expect(response.status).toBe(401);
  });

  it("с админской cookie → проксирует в importer (фейк тестов → 200)", async () => {
    const response = await deleteImports(
      new NextRequest("http://localhost:3000/api/importer/imports", {
        method: "DELETE",
        headers: { cookie: ADMIN, origin: "http://localhost:3000", host: "localhost:3000" },
      }),
    );
    expect([200, 503]).toContain(response.status);
  });
});
