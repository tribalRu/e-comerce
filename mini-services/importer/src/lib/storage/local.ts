import { constants } from "node:fs";
import { access, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { env } from "../env";
import { StorageError } from "../errors";
import type { Storage } from "./index";

/** URL, по которому Next.js сайта отдаёт файлы из public/. */
const PUBLIC_URL_PREFIX = "/images/uploads";

/**
 * Локальное хранилище для разработки: файлы лежат в public/images/uploads
 * и сразу доступны сайту по /images/uploads/{key}.
 */
export class LocalDiskStorage implements Storage {
  private readonly rootDir: string;

  constructor(rootDir?: string) {
    this.rootDir = path.resolve(process.cwd(), rootDir ?? env.LOCAL_UPLOAD_DIR);
  }

  async uploadImage(buffer: Buffer, key: string): Promise<void> {
    const target = this.resolveKey(key);

    try {
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, buffer);
    } catch (error) {
      throw new StorageError(`Не удалось сохранить файл ${key} в ${this.rootDir}`, {
        cause: error,
      });
    }
  }

  getPublicImageUrl(key: string): string {
    return `${PUBLIC_URL_PREFIX}/${normalizeKey(key)}`;
  }

  async ping(): Promise<void> {
    try {
      await mkdir(this.rootDir, { recursive: true });
      await access(this.rootDir, constants.W_OK);
    } catch (error) {
      throw new StorageError(`Каталог загрузок недоступен для записи: ${this.rootDir}`, {
        cause: error,
      });
    }
  }

  /** Не даём ключу выйти за пределы каталога загрузок. */
  private resolveKey(key: string): string {
    const target = path.resolve(this.rootDir, normalizeKey(key));
    const insideRoot = target === this.rootDir || target.startsWith(this.rootDir + path.sep);

    if (!insideRoot) {
      throw new StorageError(`Недопустимый ключ файла: ${key}`);
    }

    return target;
  }
}

/** Приводит ключ к относительному POSIX-пути без ведущих слешей. */
function normalizeKey(key: string): string {
  const normalized = key.replace(/\\/g, "/").replace(/^\/+/, "");

  if (!normalized || normalized.split("/").includes("..")) {
    throw new StorageError(`Недопустимый ключ файла: ${key}`);
  }

  return normalized;
}
