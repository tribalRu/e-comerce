import { HeadBucketCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { env } from "../env";
import { StorageError } from "../errors";
import type { Storage } from "./index";

/**
 * S3-хранилище (MinIO и совместимые) для production.
 *
 * Публичный URL собирается из S3_PUBLIC_URL: по нему изображения отдаёт
 * внешний nginx/CDN, а не сам importer. Бакет создаётся вручную или
 * инфраструктурой — importer его не создаёт, ping() только проверяет доступ
 * через HeadBucket.
 */
export class S3Storage implements Storage {
  private readonly client: S3Client;
  private readonly publicEndpoint: string;
  private readonly bucket: string;

  constructor() {
    // Значения env гарантированы, но только при STORAGE_DRIVER=s3.
    this.bucket = env.S3_BUCKET;
    this.publicEndpoint = (env.S3_PUBLIC_URL ?? "").replace(/\/+$/, "");
    this.client = new S3Client({
      endpoint: env.S3_ENDPOINT,
      region: env.S3_REGION,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
      credentials: {
        accessKeyId: env.S3_ACCESS_KEY ?? "",
        secretAccessKey: env.S3_SECRET_KEY ?? "",
      },
    });
  }

  async uploadImage(
    buffer: Buffer,
    key: string,
    contentType = contentTypeFor(key),
  ): Promise<void> {
    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: normalizeKey(key),
          Body: buffer,
          ContentType: contentType,
        }),
      );
    } catch (error) {
      throw new StorageError(`не удалось загрузить файл ${key} в bucket ${this.bucket}`, {
        cause: error,
      });
    }
  }

  getPublicImageUrl(key: string): string {
    return `${this.publicEndpoint}/${this.bucket}/${normalizeKey(key)}`;
  }

  /** Только HeadBucket: существование и доступ к бакету. */
  async ping(): Promise<void> {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
    } catch (error) {
      throw new StorageError(
        `bucket ${this.bucket} недоступен или нет прав на HeadBucket`,
        { cause: error },
      );
    }
  }
}

function normalizeKey(key: string): string {
  const normalized = key.replace(/\\/g, "/").replace(/^\/+/, "");

  if (!normalized || normalized.split("/").includes("..")) {
    throw new StorageError(`недопустимый путь файла: ${key}`);
  }

  return normalized;
}

const CONTENT_TYPES: Record<string, string> = {
  ".avif": "image/avif",
  ".gif": "image/gif",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

function contentTypeFor(key: string): string {
  const extension = key.slice(key.lastIndexOf(".")).toLowerCase();
  return CONTENT_TYPES[extension] ?? "application/octet-stream";
}
