import { createHash, createHmac } from "node:crypto";

/**
 * Клиент API importer для сайта.
 *
 * Браузер не ходит в importer напрямую: сайт проверяет админскую сессию и
 * пересылает запрос уже с HMAC-подписью. Подпись покрывает метод, путь вместе
 * с query и sha256 тела.
 *
 * Сеть и таймаут — одна попытка; такие ошибки превращаются в
 * ImporterUnavailableError, чтобы прокси ответил 503, а не висел.
 *
 * Таймаут по умолчанию — 5 с (быстрые справочные запросы). Долгие операции
 * importer'а (перевод через LLM, скачивание фото-кандидата) идут через
 * longImporterTimeoutMs(): общий таймаут обрывал бы их раньше importer'а.
 */

const DEFAULT_TIMEOUT_MS = 5_000;
/** Долгие операции: LLM-перевод (до 120 с у провайдера) + скачивание фото (до 30 с). */
const DEFAULT_LONG_TIMEOUT_MS = 180_000;
const MAX_LONG_TIMEOUT_MS = 600_000;
const MIN_SECRET_LENGTH = 32;

export interface ImporterRequestOptions {
  /** Таймаут ожидания ответа importer'а, мс. */
  timeoutMs?: number;
}

/**
 * Таймаут прокси для долгих операций importer'а.
 *
 * Настраивается переменной IMPORTER_LONG_TIMEOUT_MS (мс). Значение по
 * умолчанию заведомо больше бюджета провайдера перевода (TRANSLATE_TIMEOUT_MS
 * = 120 с), иначе сайт обрывал бы перевод раньше importer'а.
 */
export function longImporterTimeoutMs(): number {
  const raw = process.env.IMPORTER_LONG_TIMEOUT_MS;
  if (typeof raw !== "string" || raw.trim() === "") return DEFAULT_LONG_TIMEOUT_MS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_LONG_TIMEOUT_MS;
  return Math.min(Math.floor(parsed), MAX_LONG_TIMEOUT_MS);
}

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
  method: "GET" | "POST" | "PUT" | "DELETE",
  pathWithQuery: string,
  body?: unknown,
  options?: ImporterRequestOptions,
): Promise<ImporterResponse<T>> {
  const secret = internalSecret();
  const url = new URL(pathWithQuery, importerBaseUrl());
  const rawBody = body === undefined ? "" : JSON.stringify(body);
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const bodyHash = createHash("sha256").update(rawBody).digest("hex");
  const payload = `${timestamp}.${method}.${url.pathname}${url.search}.${bodyHash}`;
  const signature = createHmac("sha256", secret).update(payload).digest("hex");
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        "content-type": "application/json",
        "x-internal-timestamp": timestamp,
        "x-internal-signature": signature,
      },
      ...(method === "GET" ? {} : { body: rawBody }),
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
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
