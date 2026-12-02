// Runtime-фото: файлы, появившиеся в каталоге public/images ПОСЛЕ старта
// сервера (импорт товаров, загрузка в CMS), должны отдаваться по /images/...
//
// Почему это отдельный контракт: Next 16 в production перечисляет public/
// один раз при старте — файлы, добавленные позже, отдаются 404. Поэтому сайт
// отдаёт их собственным route handler'ом, читающим каталог с диска.
//
// Каталог с файлами задаётся PUBLIC_DIR (в prod — /var/lib/catalog/public),
// чтобы загрузки CMS и файлы importer'а лежали рядом и не терялись при сборке.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { GET } from "@/app/images/[...path]/route";
import { POST as upload } from "@/app/api/upload/route";
import { ADMIN_COOKIE, createAdminSessionToken } from "@/lib/admin-auth";

let publicDir: string;

beforeAll(async () => {
  publicDir = await mkdtemp(path.join(os.tmpdir(), "kuklamarket-public-"));
  process.env.PUBLIC_DIR = publicDir;
  await mkdir(path.join(publicDir, "images", "uploads"), { recursive: true });
});

afterAll(async () => {
  delete process.env.PUBLIC_DIR;
  await rm(publicDir, { recursive: true, force: true });
});

async function get(segments: string[]): Promise<Response> {
  return GET(new Request("http://localhost:3000/images/x"), {
    params: Promise.resolve({ path: segments }),
  });
}

describe("GET /images/[...path] — файлы, добавленные после старта сервера", () => {
  it("отдаёт файл из PUBLIC_DIR с правильным content-type", async () => {
    const bytes = Buffer.from([1, 2, 3, 4]);
    await writeFile(path.join(publicDir, "images", "uploads", "abc.webp"), bytes);

    const response = await get(["uploads", "abc.webp"]);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/webp");
    expect(Buffer.from(await response.arrayBuffer())).toEqual(bytes);
  });

  it("несуществующий файл → 404", async () => {
    const response = await get(["uploads", "missing.webp"]);
    expect(response.status).toBe(404);
  });

  it("выход за пределы каталога → 404", async () => {
    const response = await get(["..", "..", "etc", "passwd"]);
    expect(response.status).toBe(404);
  });

  it("неизвестное расширение → 404", async () => {
    await writeFile(path.join(publicDir, "images", "uploads", "note.txt"), "x");
    const response = await get(["uploads", "note.txt"]);
    expect(response.status).toBe(404);
  });
});

describe("POST /api/upload — файлы пишутся в PUBLIC_DIR", () => {
  it("загруженное фото сохраняется в каталоге публичных файлов", async () => {
    // 1×1 GIF — записывается как есть (без перекодирования sharp)
    const gif = Buffer.from(
      "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
      "base64"
    );
    const form = new FormData();
    form.append("file", new File([gif], "pic.gif", { type: "image/gif" }));

    const request = new NextRequest("http://localhost:3000/api/upload", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        host: "localhost:3000",
        cookie: `${ADMIN_COOKIE}=${createAdminSessionToken()}`,
      },
      body: form,
    });

    const response = await upload(request);
    expect(response.status).toBe(201);

    const body = (await response.json()) as { url: string };
    expect(body.url).toMatch(/^\/images\/uploads\/[0-9a-f-]+\.gif$/);

    const name = body.url.slice("/images/uploads/".length);
    expect(existsSync(path.join(publicDir, "images", "uploads", name))).toBe(true);
  });
});
