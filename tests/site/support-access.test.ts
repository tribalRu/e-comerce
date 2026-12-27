import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import {
  hashSupportToken,
  newSupportToken,
  readSupportToken,
  supportCookieOptions,
} from "@/lib/support/access";
import { allowSupportRequest, resetSupportRateLimits } from "@/lib/support/rate-limit";

it("токен уникален, длинный, в БД идёт sha256", () => {
  const token = newSupportToken();
  expect(token.length).toBeGreaterThanOrEqual(43);
  expect(newSupportToken()).not.toBe(token);
  expect(hashSupportToken(token)).toBe(createHash("sha256").update(token).digest("hex"));
});

it("cookie гостя: httpOnly, lax, 30 дней, secure по HTTPS", () => {
  const http = new Request("http://localhost:3000/");
  const https = new Request("http://localhost:3000/", { headers: { "x-forwarded-proto": "https" } });
  expect(supportCookieOptions(http)).toMatchObject({ httpOnly: true, sameSite: "lax", secure: false, maxAge: 2_592_000 });
  expect(supportCookieOptions(https).secure).toBe(true);
});

it("читает токен из cookie km_support", () => {
  const request = new Request("http://localhost:3000/", {
    headers: { cookie: "a=1; km_support=tok%2B1; b=2" },
  });
  expect(readSupportToken(request)).toBe("tok+1");
  expect(readSupportToken(new Request("http://localhost:3000/"))).toBeNull();
  expect(
    readSupportToken(new Request("http://localhost:3000/", { headers: { cookie: "km_support=" } })),
  ).toBeNull();
});

describe("rate limit", () => {
  beforeEach(resetSupportRateLimits);
  it("пропускает limit запросов за окно и отпускает после", () => {
    expect(allowSupportRequest("k", 2, 1000, 1000)).toBe(true);
    expect(allowSupportRequest("k", 2, 1000, 1100)).toBe(true);
    expect(allowSupportRequest("k", 2, 1000, 1200)).toBe(false);
    expect(allowSupportRequest("k", 2, 1000, 2100)).toBe(true);
  });
});
