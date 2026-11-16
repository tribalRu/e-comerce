import { z } from "zod";

/**
 * Валидация запроса на импорт: 1–5 уникальных HTTP/HTTPS-URL.
 *
 * Схема не знает о поддерживаемых источниках — это ответственность
 * detectSource() (src/lib/sources). Здесь проверяется только форма данных,
 * чтобы API мог вернуть единый 400 с понятными деталями.
 */

export const MAX_IMPORT_URLS = 5;

const SUPPORTED_PROTOCOLS = new Set(["http:", "https:"]);

const importUrlSchema = z
  .string()
  .trim()
  .min(1, "URL не может быть пустым")
  .max(2048, "URL не может быть длиннее 2048 символов")
  .superRefine((value, ctx) => {
    if (!isHttpUrl(value)) {
      ctx.addIssue({
        code: "custom",
        message: "Ожидается корректный HTTP/HTTPS URL",
      });
    }
  });

export const importRequestSchema = z
  .object({
    urls: z
      .array(importUrlSchema)
      .min(1, "Укажите хотя бы один URL")
      .max(MAX_IMPORT_URLS, `За один раз можно импортировать не больше ${MAX_IMPORT_URLS} URL`),
  })
  .superRefine((value, ctx) => {
    const seen = new Map<string, number>();

    value.urls.forEach((url, index) => {
      const key = normalizeUrlForComparison(url);
      if (!key) return;

      const firstIndex = seen.get(key);
      if (firstIndex !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["urls", index],
          message: `Дубликат URL (совпадает с urls[${firstIndex}])`,
        });
        return;
      }

      seen.set(key, index);
    });
  });

export type ImportRequest = z.infer<typeof importRequestSchema>;

/** Проверка URL без исключений: используется и в схеме, и в detectSource. */
export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return SUPPORTED_PROTOCOLS.has(url.protocol) && url.hostname.length > 0;
  } catch {
    return false;
  }
}

/**
 * Ключ для поиска дубликатов внутри одного запроса.
 * Игнорирует www, регистр домена, hash и завершающий слэш пути, чтобы
 * `https://www.amazon.com/dp/X/` и `https://amazon.com/dp/X` считались одним URL.
 */
export function normalizeUrlForComparison(value: string): string | null {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const port = url.port ? `:${url.port}` : "";

    return `${host}${port}${path}${url.search}`;
  } catch {
    return null;
  }
}

/** Превращает ошибку zod в список понятных строк для details в ответе API. */
export function formatZodIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = issue.path.join(".");
    return path ? `${path}: ${issue.message}` : issue.message;
  });
}
