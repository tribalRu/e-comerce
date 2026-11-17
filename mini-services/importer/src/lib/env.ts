import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

/**
 * Валидация окружения модуля импорта.
 *
 * Next.js сам читает .env из своего корня, а воркер и скрипты запускаются через
 * tsx и .env не подхватывают — поэтому файл загружается здесь. Ошибка валидации
 * останавливает процесс сразу, без «тихого» дефолта для обязательных значений.
 */

let envFileLoaded = false;

/** Загружает mini-services/importer/.env (один раз, если файл существует). */
function loadEnvFile(): void {
  if (envFileLoaded) return;
  envFileLoaded = true;

  // В env.ts намеренно используется console: логгер сам зависит от этого модуля.
  if (typeof process.loadEnvFile !== "function") return;

  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;

  try {
    process.loadEnvFile(envPath);
  } catch (error) {
    console.warn(`[importer] не удалось прочитать ${envPath}:`, error);
  }
}

/** Пустая строка в .env должна означать «значение не задано», а не "". */
const optionalString = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().optional(),
);

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),

    // Собственная БД importer (Import/ImportItem). Путь file:./importer.db
    // считается от mini-services/importer/prisma/schema.prisma.
    IMPORTER_DATABASE_URL: z.string().min(1),

    // Секрет подписи админской cookie km_admin (та же, что на основном сайте).
    // Необязателен: без него API импорта отвечает 401.
    ADMIN_SESSION_SECRET: optionalString,

    // Внутренний API сайта: подпись HMAC-SHA256 и базовый URL.
    INTERNAL_API_SECRET: z.string().min(32, "INTERNAL_API_SECRET — минимум 32 символа"),
    SITE_INTERNAL_URL: z.string().url(),

    REDIS_HOST: z.string().min(1).default("localhost"),
    REDIS_PORT: z.coerce.number().int().positive().max(65_535).default(6379),
    REDIS_QUEUE_PREFIX: z.string().min(1).default("catalog"),

    STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
    LOCAL_UPLOAD_DIR: z.string().min(1).default("../../public/images/uploads"),
    MINIO_ENDPOINT: optionalString,
    MINIO_PUBLIC_ENDPOINT: optionalString,
    MINIO_ACCESS_KEY: optionalString,
    MINIO_SECRET_KEY: optionalString,
    MINIO_BUCKET: z.string().min(1).default("catalog-images"),

    CRAWLBASE_TOKEN: optionalString,
    FIRECRAWL_API_KEY: optionalString,

    WORKER_CONCURRENCY: z.coerce.number().int().positive().max(50).default(1),
    WORKER_QUEUE_NAME: z.string().min(1).default("scrape"),
  })
  .superRefine((value, ctx) => {
    if (value.STORAGE_DRIVER !== "s3") return;

    const required = [
      ["MINIO_ENDPOINT", value.MINIO_ENDPOINT],
      ["MINIO_PUBLIC_ENDPOINT", value.MINIO_PUBLIC_ENDPOINT],
      ["MINIO_ACCESS_KEY", value.MINIO_ACCESS_KEY],
      ["MINIO_SECRET_KEY", value.MINIO_SECRET_KEY],
    ] as const;

    for (const [key, current] of required) {
      if (!current) {
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: `${key} обязателен при STORAGE_DRIVER=s3`,
        });
      }
    }
  });

export type Env = z.infer<typeof envSchema>;

loadEnvFile();

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
    .join("; ");

  throw new Error(
    `Некорректные переменные окружения importer: ${details}. ` +
      "Проверьте mini-services/importer/.env, шаблон — .env.example.",
  );
}

export const env: Env = parsed.data;
