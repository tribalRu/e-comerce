import pino from "pino";
import { env } from "./env";

/**
 * Логгер модуля импорта.
 * Секреты в логи не попадают: ключи API и доступы MinIO вырезаются редактором.
 */
export const logger = pino({
  level: env.LOG_LEVEL,
  base: { service: "importer" },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    paths: [
      "CRAWLBASE_TOKEN",
      "FIRECRAWL_API_KEY",
      "MINIO_ACCESS_KEY",
      "MINIO_SECRET_KEY",
      "ADMIN_SESSION_SECRET",
      "INTERNAL_API_SECRET",
      "*.CRAWLBASE_TOKEN",
      "*.FIRECRAWL_API_KEY",
      "*.MINIO_ACCESS_KEY",
      "*.MINIO_SECRET_KEY",
      "*.ADMIN_SESSION_SECRET",
      "*.INTERNAL_API_SECRET",
    ],
    censor: "[redacted]",
  },
});
