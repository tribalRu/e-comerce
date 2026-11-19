import { LocalDiskStorage } from "./local";
import { S3Storage } from "./s3";
import { env } from "../env";

/**
 * Абстракция хранилища изображений.
 *
 * dev  — LocalDiskStorage (файлы в public/images/uploads),
 * prod — S3Storage (MinIO).
 *
 * ping() нужен healthcheck-у: проверяет, что хранилище доступно на запись/чтение,
 * не загружая реальное изображение.
 */
export interface Storage {
  uploadImage(buffer: Buffer, key: string, contentType?: string): Promise<void>;
  getPublicImageUrl(key: string): string;
  ping(): Promise<void>;
}

export { LocalDiskStorage, S3Storage };

let storage: Storage | null = null;

/** Фабрика хранилища по STORAGE_DRIVER (singleton на процесс). */
export function getStorage(): Storage {
  if (!storage) {
    storage = env.STORAGE_DRIVER === "s3" ? new S3Storage() : new LocalDiskStorage();
  }

  return storage;
}
