import { NextResponse } from "next/server";
import { ImporterError } from "../errors";
import { logger } from "../logger";
import { UnsupportedSourceError } from "../scrapers/base";

/**
 * Ошибки HTTP-слоя и единый формат ответа об ошибке.
 *
 * Ответ всегда имеет вид { error: { code, message, details? } }.
 * Внутренние причины (Prisma, Redis, stack trace) остаются в логах:
 * клиент видит только безопасное сообщение.
 */

// Класс живёт рядом со скраперами (там же, где остальные ошибки источников);
// реэкспорт сохраняет единую идентичность класса для instanceof.
export { UnsupportedSourceError };

export class ValidationError extends ImporterError {
  readonly code = "VALIDATION_ERROR";
  readonly details?: string[];

  constructor(message: string, details?: string[], options?: ErrorOptions) {
    super(message, options);
    this.details = details;
  }
}

export class UnauthorizedError extends ImporterError {
  readonly code = "UNAUTHORIZED";

  constructor(message = "Неверная подпись запроса") {
    super(message);
  }
}

export class RateLimitedError extends ImporterError {
  readonly code = "RATE_LIMITED";

  constructor(message: string) {
    super(message);
  }
}

export class ConflictError extends ImporterError {
  readonly code = "CONFLICT";

  constructor(message: string) {
    super(message);
  }
}

export class NotFoundError extends ImporterError {
  readonly code = "NOT_FOUND";

  constructor(message = "Импорт не найден") {
    super(message);
  }
}

/** Сайт недоступен: справочник характеристик не удалось получить. */
export class ServiceUnavailableError extends ImporterError {
  readonly code = "SITE_UNAVAILABLE";

  constructor(message = "Сайт недоступен", options?: ErrorOptions) {
    super(message, options);
  }
}

export class DatabaseError extends ImporterError {
  readonly code = "DATABASE_ERROR";

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
  }
}

export class QueueError extends ImporterError {
  readonly code = "QUEUE_ERROR";

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
  }
}

interface ErrorBody {
  error: {
    code: string;
    message: string;
    details?: string[];
  };
}

/** Преобразует любую ошибку в безопасный HTTP-ответ. */
export function errorResponse(error: unknown): NextResponse<ErrorBody> {
  if (error instanceof ValidationError) {
    return jsonError(400, error.code, error.message, error.details);
  }

  if (error instanceof UnsupportedSourceError) {
    return jsonError(400, "UNSUPPORTED_SOURCE", error.message);
  }

  if (error instanceof UnauthorizedError) {
    return jsonError(401, error.code, error.message);
  }

  if (error instanceof RateLimitedError) {
    return jsonError(429, error.code, error.message);
  }

  if (error instanceof ConflictError) {
    return jsonError(409, error.code, error.message);
  }

  if (error instanceof NotFoundError) {
    return jsonError(404, error.code, error.message);
  }

  if (error instanceof ServiceUnavailableError) {
    logger.warn({ err: error.cause ?? error, code: error.code }, error.message);
    return jsonError(503, error.code, error.message);
  }

  if (error instanceof DatabaseError || error instanceof QueueError) {
    logger.error({ err: error.cause ?? error, code: error.code }, error.message);
    return jsonError(500, error.code, error.message);
  }

  // Неожиданная ошибка: детали только в лог, клиенту — общее сообщение.
  logger.error({ err: error }, "Необработанная ошибка API импорта");
  return jsonError(500, "INTERNAL_ERROR", "Внутренняя ошибка сервера");
}

function jsonError(
  status: number,
  code: string,
  message: string,
  details?: string[],
): NextResponse<ErrorBody> {
  return NextResponse.json<ErrorBody>(
    { error: { code, message, ...(details?.length ? { details } : {}) } },
    { status, headers: { "cache-control": "no-store" } },
  );
}
