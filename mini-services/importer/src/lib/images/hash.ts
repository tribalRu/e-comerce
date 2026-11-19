import { createHash } from "node:crypto";

/** SHA-256 исходных байт изображения: ключ хранения и дедупликация. */
export function sha256(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}
