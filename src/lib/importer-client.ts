import { createHash, createHmac } from "node:crypto";

/**
 * Клиент API importer для сайта.
 *
 * Браузер не ходит в importer напрямую: сайт проверяет админскую сессию и
 * пересылает запрос уже с HMAC-подписью. Подпись покрывает метод, путь вместе
 * с query и sha256 тела.
 *
 * Сеть и таймаут (5 с) — одна попытка; такие ошибки превращаются в
 * ImporterUnavailableError, чтобы прокси ответил 503, а не висел.
 */

const DEFAULT_TIMEOUT_MS = 5_000;
const MIN_SECRET_LENGTH = 32;

export class ImporterUnavailableError extends Error {
  constructor(message = "Сервис импорта недоступен", options?: ErrorOptions) {
    super(message, options);
    this.name = "ImporterUnavailableError";
  }
}

export class ImporterHttpError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(
    status: number,
    code: string,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "ImporterHttpError";
    this.status = status;
    this.code = code;
  }
}

export interface ImporterResponse<T = unknown> {
  status: number;
  body: T;
}

function importerBaseUrl(): string {
  return (process.env.IMPORTER_URL ?? "http://127.0.0.1:3001").replace(/\/+$/, "");
}

function internalSecret(): string {
  const secret = process.env.INTERNAL_API_SECRET;
  if (!secret || secret.length < MIN_SECRET_LENGTH) {
    throw new ImporterUnavailableError("Сервис импорта не настроен");
  }
  return secret;
}

export async function importerRequest<T = unknown>(
  method: "GET" | "POST",
  pathWithQuery: string,
  body?: unknown,
): Promise<ImporterResponse<T>> {
  const secret = internalSecret();
  const url = new URL(pathWithQuery, importerBaseUrl());
  const rawBody = body === undefined ? "" : JSON.stringify(body);
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const bodyHash = createHash("sha256").update(rawBody).digest("hex");
  const payload = `${timestamp}.${method}.${url.pathname}${url.search}.${bodyHash}`;
  const signature = createHmac("sha256", secret).update(payload).digest("hex");

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        "content-type": "application/json",
        "x-internal-timestamp": timestamp,
        "x-internal-signature": signature,
      },
      ...(method === "POST" ? { body: rawBody } : {}),
      cache: "no-store",
      signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    });
  } catch (error) {
    throw new ImporterUnavailableError("Сервис импорта недоступен", {
      cause: error,
    });
  }

  const text = await response.text().catch(() => "");
  const parsed = parseJson(text);

  if (!response.ok) {
    const details = readError(parsed);
    throw new ImporterHttpError(
      response.status,
      details.code,
      details.message,
    );
  }

  return { status: response.status, body: parsed as T };
}

function parseJson(text: string): unknown {
  if (text === "") return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function readError(body: unknown): { code: string; message: string } {
  if (typeof body === "object" && body !== null) {
    const error = (body as { error?: unknown }).error;
    if (typeof error === "object" && error !== null) {
      const code = (error as { code?: unknown }).code;
      const message = (error as { message?: unknown }).message;
      return {
        code: typeof code === "string" ? code : "IMPORTER_ERROR",
        message:
          typeof message === "string" ? message : "Ошибка сервиса импорта",
      };
    }
  }

  return { code: "IMPORTER_ERROR", message: "Ошибка сервиса импорта" };
}
