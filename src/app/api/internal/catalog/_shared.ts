import { NextResponse } from "next/server";
import { internalError } from "@/lib/internal-auth";

/** Общие помощники внутреннего API каталога (файл с "_" не является роутом). */

type ErrorBody = { error: { code: string; message: string } };

export function invalidRequest(message = "Некорректные данные запроса"): NextResponse<ErrorBody> {
  return internalError(400, "VALIDATION_ERROR", message);
}

export function parseJsonBody(
  body: string,
): { ok: true; data: unknown } | { ok: false; response: NextResponse<ErrorBody> } {
  try {
    return { ok: true, data: JSON.parse(body) };
  } catch {
    return { ok: false, response: invalidRequest("Тело запроса должно быть корректным JSON") };
  }
}

/** id в динамическом роуте — только положительное целое. */
export function parseProductId(
  value: string,
): number | NextResponse<ErrorBody> {
  if (!/^\d+$/.test(value)) {
    return invalidRequest("id товара должен быть положительным целым числом");
  }

  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) {
    return invalidRequest("id товара должен быть положительным целым числом");
  }

  return id;
}

/** Проверка HTTP/HTTPS-ссылки без исключений. */
export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && url.hostname.length > 0;
  } catch {
    return false;
  }
}

/** Ошибка Prisma P2002 без импорта типа из сгенерированного клиента. */
export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}
