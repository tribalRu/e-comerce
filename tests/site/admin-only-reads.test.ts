// Контрактные тесты: читающие эндпоинты админки (/api/images, /api/spec-options)
// отдают данные только с действующей админской cookie. Наружу (витрине) они
// не нужны: список файлов на диске и справочники — внутренние данные CMS.

import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { createAdminSessionToken, ADMIN_COOKIE } from "@/lib/admin-auth";
import { GET as getImages } from "@/app/api/images/route";
import { GET as getSpecOptions } from "@/app/api/spec-options/route";

const ADMIN = `${ADMIN_COOKIE}=${createAdminSessionToken()}`;

function request(url: string, withAdmin: boolean): NextRequest {
  return new NextRequest(url, {
    headers: withAdmin ? { cookie: ADMIN } : {},
  });
}

describe("GET /api/images", () => {
  it("без админской cookie → 401", async () => {
    const response = await getImages(
      request("http://localhost:3000/api/images", false)
    );
    expect(response.status).toBe(401);
  });

  it("с админской cookie → 200", async () => {
    const response = await getImages(
      request("http://localhost:3000/api/images", true)
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(Array.isArray(body)).toBe(true);
  });
});

describe("GET /api/spec-options", () => {
  it("без админской cookie → 401", async () => {
    const response = await getSpecOptions(
      request("http://localhost:3000/api/spec-options", false)
    );
    expect(response.status).toBe(401);
  });

  it("с админской cookie → 200 со справочниками", async () => {
    const response = await getSpecOptions(
      request("http://localhost:3000/api/spec-options", true)
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(Array.isArray(body.items)).toBe(true);
  });
});
