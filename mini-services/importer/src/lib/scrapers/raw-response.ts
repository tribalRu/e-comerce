import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { env } from "../env";
import { logger } from "../logger";
import { resolveFromRepoRoot } from "../paths";

/**
 * Сохранение сырого ответа провайдера для разбора и фикстур.
 *
 * Файл: logs/{source}/{timestamp}-{urlHash}.json (каталог в .gitignore).
 * Заголовки запроса/ответа не пишутся, поэтому Authorization не попадает
 * в файл. Дополнительно значения ключей вырезаются из содержимого — на
 * случай, если провайдер вернул их в теле ответа.
 *
 * Запись best-effort: сбой логируется, но не ломает импорт.
 */

export interface RawResponseInput {
  source: string;
  url: string;
  /** HTML-ответ провайдера (Firecrawl, Crawlbase). */
  html?: string;
  /** Разобранный JSON сайдкара (YouLoveIt) — сохраняется целиком. */
  data?: unknown;
  provider: {
    name: string;
    endpoint: string;
  };
  statusCode?: number;
  creditsUsed?: number;
  fetchedAt?: Date;
}

export function rawResponseDir(source: string): string {
  return path.join(resolveFromRepoRoot("mini-services/importer/logs"), source);
}

export async function saveRawResponse(
  input: RawResponseInput,
): Promise<string | null> {
  const fetchedAt = input.fetchedAt ?? new Date();
  const filePath = path.join(
    rawResponseDir(input.source),
    `${formatTimestamp(fetchedAt)}-${hashUrl(input.url)}.json`,
  );

  const payload = {
    source: input.source,
    url: input.url,
    fetchedAt: fetchedAt.toISOString(),
    provider: input.provider.name,
    endpoint: input.provider.endpoint,
    ...(input.statusCode !== undefined ? { statusCode: input.statusCode } : {}),
    ...(input.creditsUsed !== undefined ? { creditsUsed: input.creditsUsed } : {}),
    ...(input.html !== undefined ? { html: input.html } : {}),
    ...(input.data !== undefined ? { data: input.data } : {}),
  };

  try {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, redactSecrets(JSON.stringify(payload)), "utf8");

    return filePath;
  } catch (error) {
    logger.warn(
      { err: error, source: input.source, url: input.url },
      "Не удалось сохранить сырой ответ провайдера",
    );

    return null;
  }
}

/** ISO-время без символов, недопустимых в имени файла. */
function formatTimestamp(date: Date): string {
  return date.toISOString().replace(/[:.]/g, "-");
}

function hashUrl(url: string): string {
  return createHash("sha256").update(url).digest("hex").slice(0, 16);
}

/** Вырезает известные секреты из сериализованного ответа. */
function redactSecrets(text: string): string {
  let result = text;

  for (const secret of [env.FIRECRAWL_API_KEY, env.CRAWLBASE_TOKEN]) {
    if (secret && secret.length >= 8) {
      result = result.split(secret).join("[redacted]");
    }
  }

  return result;
}
