import pino from "pino";
import { env } from "./env";

/**
 * Логгер модуля импорта.
 * Секреты в логи не попадают: ключи API и доступы S3 вырезаются редактором.
 */
export const logger = pino({
  level: env.LOG_LEVEL,
  base: { service: "importer" },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    paths: [
      "CRAWLBASE_TOKEN",
      "FIRECRAWL_API_KEY",
      "S3_ACCESS_KEY",
      "S3_SECRET_KEY",
      "ADMIN_SESSION_SECRET",
      "INTERNAL_API_SECRET",
      "*.CRAWLBASE_TOKEN",
      "*.FIRECRAWL_API_KEY",
      "*.S3_ACCESS_KEY",
      "*.S3_SECRET_KEY",
      "*.ADMIN_SESSION_SECRET",
      "*.INTERNAL_API_SECRET",
    ],
    censor: "[redacted]",
  },
});
