import {
  CreateBucketCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { env } from "../env";
import { StorageError } from "../errors";
import type { Storage } from "./index";

/**
 * S3-хранилище (MinIO) для production.
 * Публичный URL собирается из MINIO_PUBLIC_ENDPOINT: он может отличаться от
 * внутреннего адреса, по которому importer обращается к MinIO.
 */
export class S3Storage implements Storage {
  private readonly client: S3Client;
  private readonly publicEndpoint: string;
  private readonly bucket: string;
  private bucketReady: Promise<void> | null = null;

  constructor() {
    // Валидация env гарантирует, что при STORAGE_DRIVER=s3 значения заданы.
    this.bucket = env.MINIO_BUCKET;
    this.publicEndpoint = (env.MINIO_PUBLIC_ENDPOINT ?? "").replace(/\/+$/, "");
    this.client = new S3Client({
      endpoint: env.MINIO_ENDPOINT,
      region: "us-east-1",
      forcePathStyle: true,
      credentials: {
        accessKeyId: env.MINIO_ACCESS_KEY ?? "",
        secretAccessKey: env.MINIO_SECRET_KEY ?? "",
      },
    });
  }

  async uploadImage(buffer: Buffer, key: string): Promise<void> {
    await this.ensureBucket();

    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: normalizeKey(key),
          Body: buffer,
          ContentType: contentTypeFor(key),
        }),
      );
    } catch (error) {
      throw new StorageError(`Не удалось загрузить файл ${key} в bucket ${this.bucket}`, {
        cause: error,
      });
    }
  }

  getPublicImageUrl(key: string): string {
    return `${this.publicEndpoint}/${this.bucket}/${normalizeKey(key)}`;
  }

  async ping(): Promise<void> {
    await this.ensureBucket();
  }

  /** Bucket создаётся один раз при первом обращении (идемпотентно). */
  private async ensureBucket(): Promise<void> {
    if (!this.bucketReady) {
      this.bucketReady = (async () => {
        try {
          await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
        } catch (error) {
          if (!isNotFound(error)) throw error;
          await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }));
        }
      })().catch((error: unknown) => {
        this.bucketReady = null;
        throw new StorageError(`Bucket ${this.bucket} недоступен`, { cause: error });
      });
    }

    await this.bucketReady;
  }
}

function isNotFound(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;

  const candidate = error as {
    name?: string;
    $metadata?: { httpStatusCode?: number };
  };

  return candidate.name === "NotFound" || candidate.$metadata?.httpStatusCode === 404;
}

function normalizeKey(key: string): string {
  const normalized = key.replace(/\\/g, "/").replace(/^\/+/, "");

  if (!normalized || normalized.split("/").includes("..")) {
    throw new StorageError(`Недопустимый ключ файла: ${key}`);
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
