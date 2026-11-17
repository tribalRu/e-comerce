import { constants } from "node:fs";
import { access, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { env } from "../env";
import { StorageError } from "../errors";
import { resolveFromRepoRoot } from "../paths";
import type { Storage } from "./index";

/** URL, по которому Next.js сайта отдаёт файлы из public/. */
const PUBLIC_URL_PREFIX = "/images/uploads";

/**
 * Локальный диск для разработки: файлы лежат в public/images/uploads,
 * а сайт раздаёт их по /images/uploads/{key}.
 *
 * Каталог задаётся LOCAL_UPLOAD_DIR относительно корня монорепо, поэтому
 * одинаково работает при запуске из корня и из mini-services/importer.
 */
export class LocalDiskStorage implements Storage {
  private readonly rootDir: string;

  constructor(rootDir?: string) {
    this.rootDir = resolveFromRepoRoot(rootDir ?? env.LOCAL_UPLOAD_DIR);
  }

  async uploadImage(buffer: Buffer, key: string): Promise<void> {
    const target = this.resolveKey(key);

    try {
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, buffer);
    } catch (error) {
      throw new StorageError(`не удалось сохранить файл ${key} в ${this.rootDir}`, {
        cause: error,
      });
    }
  }

  getPublicImageUrl(key: string): string {
    return `${PUBLIC_URL_PREFIX}/${normalizeKey(key)}`;
  }

  /** Проверка хранилища: каталог доступен на запись и чтение. */
  async ping(): Promise<void> {
    const probe = path.join(
      this.rootDir,
      `.ping-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.tmp`,
    );
    const payload = "storage-ping";

    try {
      await mkdir(this.rootDir, { recursive: true });
      await access(this.rootDir, constants.W_OK);
      await writeFile(probe, payload, "utf8");
      const readBack = await readFile(probe, "utf8");
      if (readBack !== payload) {
        throw new Error("содержимое тестового файла не совпало");
      }
    } catch (error) {
      throw new StorageError(`каталог хранения недоступен для записи: ${this.rootDir}`, {
        cause: error,
      });
    } finally {
      await unlink(probe).catch(() => {
        // Файл мог не создаться — удалять нечего.
      });
    }
  }

  /** Не даёт выйти за пределы каталога хранения. */
  private resolveKey(key: string): string {
    const target = path.resolve(this.rootDir, normalizeKey(key));
    const insideRoot = target === this.rootDir || target.startsWith(this.rootDir + path.sep);

    if (!insideRoot) {
      throw new StorageError(`недопустимый путь файла: ${key}`);
    }

    return target;
  }
}

/** Приводит ключ к относительному POSIX-виду для ссылок сайта. */
function normalizeKey(key: string): string {
  const normalized = key.replace(/\\/g, "/").replace(/^\/+/, "");

  if (!normalized || normalized.split("/").includes("..")) {
    throw new StorageError(`недопустимый путь файла: ${key}`);
  }

  return normalized;
}
