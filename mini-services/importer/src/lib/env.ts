import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

/**
 * Проверка окружения модуля импорта.
 *
 * Next.js сам читает .env в своём процессе, а воркер запускается через tsx и
 * .env не подхватывает — поэтому файл загружается здесь. Ошибки валидации
 * печатаются списком и сразу останавливают процесс, чтобы не работать с
 * неполной конфигурацией: <ключ> не должен быть пустым.
 */

let envFileLoaded = false;

/** Подхватывает mini-services/importer/.env (только если файл существует). */
function loadEnvFile(): void {
  if (envFileLoaded) return;
  envFileLoaded = true;

  // В env.ts запрещено использовать console: логгер сам зависит от этого файла.
  if (typeof process.loadEnvFile !== "function") return;

  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;

  try {
    process.loadEnvFile(envPath);
  } catch (error) {
    console.warn(`[importer] не удалось прочитать ${envPath}:`, error);
  }
}

/** Пустая строка в .env считается «не задано», а не "". */
const optionalString = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().optional(),
);

/** То же для опциональных чисел: пустое значение — «не задано», а не 0. */
const optionalNumber = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.coerce.number().int().positive().max(600_000).optional(),
);

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),

    // Собственная БД importer (Import/ImportItem). Путь file:./importer.db
    // считается от mini-services/importer/prisma/schema.prisma.
    // Рекомендуется connection_limit=1&socket_timeout=5: одна запись за раз,
    // ожидание блокировки вместо SQLITE_BUSY.
    IMPORTER_DATABASE_URL: z.string().min(1),

    // Секрет подписи запросов сайта к importer (общий с сайтом).
    INTERNAL_API_SECRET: z.string().min(32, "INTERNAL_API_SECRET — минимум 32 символа"),
    SITE_INTERNAL_URL: z.string().url(),

    // Не больше стольких импортов kind=import за последний час.
    IMPORT_MAX_PER_HOUR: z.coerce.number().int().positive().max(1_000).default(20),
    // Ретеншн: сколько завершённых импортов хранить (сверх лимита удаляется
    // каскадом: ImportItem + ImageCandidate). SeenImage и Translation не
    // затрагиваются. Сырые ответы скраперов чистятся по возрасту.
    IMPORT_RETENTION_COUNT: z.coerce.number().int().positive().max(10_000).default(200),
    IMPORT_LOG_RETENTION_DAYS: z.coerce.number().int().nonnegative().max(3650).default(30),
    // Пауза между refresh одного товара.
    REFRESH_COOLDOWN_SECONDS: z.coerce.number().int().nonnegative().max(86_400).default(300),

    // Redis только через URL: redis://[:password@]host:port[/db].
    // Явный 127.0.0.1, а не localhost, чтобы не уйти в IPv6 (::1).
    REDIS_URL: z.string().url(),
    REDIS_QUEUE_PREFIX: z.string().min(1).default("catalog"),

    STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
    // Путь относительно корня монорепо (см. src/lib/paths.ts).
    LOCAL_UPLOAD_DIR: z.string().min(1).default("public/images/uploads"),
    S3_ENDPOINT: optionalString,
    S3_REGION: z.string().min(1).default("us-east-1"),
    S3_ACCESS_KEY: optionalString,
    S3_SECRET_KEY: optionalString,
    S3_BUCKET: z.string().min(1).default("catalog-images"),
    S3_PUBLIC_URL: optionalString,
    S3_FORCE_PATH_STYLE: z
      .enum(["true", "false"])
      .default("true")
      .transform((value) => value === "true"),

    CRAWLBASE_TOKEN: optionalString,
    // Базовый URL Crawlbase без завершающего слеша. В тестах подменяется
    // локальным mock-сервером, в production — https://api.crawlbase.com.
    CRAWLBASE_BASE_URL: z.string().url().default("https://api.crawlbase.com"),
    // Таймаут одного обхода. Провайдер рекомендует не меньше 90 с: среднее
    // время ответа 4–10 с, но тяжёлые страницы с JS-рендерингом идут дольше.
    CRAWLBASE_TIMEOUT_MS: z.coerce.number().int().positive().max(600_000).default(90_000),
    FIRECRAWL_API_KEY: optionalString,
    // Базовый URL Firecrawl без завершающего слеша. В тестах подменяется
    // локальным mock-сервером, в production — https://api.firecrawl.dev.
    FIRECRAWL_BASE_URL: z.string().url().default("https://api.firecrawl.dev"),

    // Python-сайдкар YouLoveIt. Пустой YOULOVEIT_PYTHON означает
    // services/youloveit-scraper/.venv/Scripts/python.exe (Windows) или
    // .venv/bin/python (остальные ОС).
    YOULOVEIT_PYTHON: optionalString,
    YOULOVEIT_TIMEOUT_MS: z.coerce.number().int().positive().max(600_000).default(60_000),
    YOULOVEIT_INCLUDE_CREDITED_PHOTOS: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),
    YOULOVEIT_INCLUDE_DESCRIPTION: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),

    // Image pipeline (Этап 6). Сколько валидных картинок максимум регистрировать
    // у одного товара; порядок исходного списка сохраняется.
    IMAGE_MAX_PER_ITEM: z.coerce.number().int().positive().max(50).default(8),
    // Обогащение (этап 9): порог авто-принятия кандидата youloveit (0..1) и
    // сколько кандидатов картинок сохранять на элемент для ручного выбора.
    IMAGE_AUTO_MATCH_THRESHOLD: z.coerce.number().min(0).max(1).default(0.55),
    IMAGE_MAX_CANDIDATES_PER_ITEM: z.coerce.number().int().positive().max(50).default(24),

    // Перевод (этап 9). Цепочка провайдеров: zai (нужен .z-ai-config),
    // openai-compat (облачный или любой OpenAI-совместимый эндпоинт) и
    // openai-compat-local (локальный Ollama/LM Studio). Ни один не настроен —
    // перевод пропускается. TRANSLATE_MODEL/TRANSLATE_LOCAL_MODEL — список
    // моделей через запятую, модели перебираются по порядку.
    TRANSLATE_PROVIDER_CHAIN: optionalString,
    TRANSLATE_BASE_URL: optionalString,
    TRANSLATE_API_KEY: optionalString,
    TRANSLATE_MODEL: optionalString,
    TRANSLATE_TIMEOUT_MS: z.coerce.number().int().positive().max(600_000).default(120_000),
    TRANSLATE_LOCAL_BASE_URL: optionalString,
    TRANSLATE_LOCAL_API_KEY: optionalString,
    TRANSLATE_LOCAL_MODEL: optionalString,
    // NVIDIA NIM (build.nvidia.com) — запасной OpenAI-совместимый провайдер.
    TRANSLATE_NVIDIA_BASE_URL: optionalString,
    TRANSLATE_NVIDIA_API_KEY: optionalString,
    TRANSLATE_NVIDIA_MODEL: optionalString,
    // Лимит одной попытки локального провайдера: локальная модель на CPU
    // отвечает минутами, общий TRANSLATE_TIMEOUT_MS её обрезает.
    TRANSLATE_LOCAL_TIMEOUT_MS: optionalNumber,
    // Бюджет времени на всю цепочку перевода: держать ниже 180000 — таймаута
    // прокси сайта IMPORTER_LONG_TIMEOUT_MS, иначе сайт отвалится раньше импортёра.
    TRANSLATE_TOTAL_TIMEOUT_MS: z.coerce.number().int().positive().max(600_000).default(150_000),
    // Разрешает скачивание с приватных адресов только для локальных тестов.
    // В production значение true запрещено ниже в superRefine.
    IMAGE_ALLOW_PRIVATE_HOSTS: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),

    // stub — детерминированная заглушка (Этап 4), real — настоящие адаптеры
    // (Этап 5). По умолчанию stub вне production и real в production; NODE_ENV
    // здесь используется только как значение по умолчанию, а не вместо режима.
    SCRAPER_MODE: z.enum(["stub", "real"]).optional(),

    WORKER_CONCURRENCY: z.coerce.number().int().positive().max(50).default(1),
    WORKER_QUEUE_NAME: z.string().min(1).default("scrape"),
  })
  .superRefine((value, ctx) => {
    if (value.NODE_ENV === "production" && value.IMAGE_ALLOW_PRIVATE_HOSTS) {
      ctx.addIssue({
        code: "custom",
        path: ["IMAGE_ALLOW_PRIVATE_HOSTS"],
        message: "IMAGE_ALLOW_PRIVATE_HOSTS=true запрещён при NODE_ENV=production",
      });
    }

    if (value.STORAGE_DRIVER !== "s3") return;

    // Бакет создаётся вручную/инфраструктурой; importer только проверяет
    // доступ к нему через HeadBucket.
    const required = [
      ["S3_ENDPOINT", value.S3_ENDPOINT],
      ["S3_ACCESS_KEY", value.S3_ACCESS_KEY],
      ["S3_SECRET_KEY", value.S3_SECRET_KEY],
      ["S3_PUBLIC_URL", value.S3_PUBLIC_URL],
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

export type Env = Omit<z.infer<typeof envSchema>, "SCRAPER_MODE"> & {
  SCRAPER_MODE: "stub" | "real";
};

loadEnvFile();

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
    .join("; ");

  throw new Error(
    `Некорректное окружение importer: ${details}. ` +
      "Проверьте mini-services/importer/.env, шаблон — .env.example.",
  );
}

export const env: Env = {
  ...parsed.data,
  SCRAPER_MODE:
    parsed.data.SCRAPER_MODE ?? (parsed.data.NODE_ENV === "production" ? "real" : "stub"),
};
