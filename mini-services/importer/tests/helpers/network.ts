import { expect } from "vitest";

/**
 * Сетевой guard для unit-тестов: unit-тесты могут вешать только
 * mock-серверы на 127.0.0.1 — все походы вне этого диапазона
 * падают как нарушение.
 */
export function expectLocalRequest(url: string): void {
  expect(isLocalUrl(url)).toBe(true);
}

function isLocalUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    return host === "localhost" || host === "::1" || /^127\./.test(host);
  } catch {
    return false;
  }
}
