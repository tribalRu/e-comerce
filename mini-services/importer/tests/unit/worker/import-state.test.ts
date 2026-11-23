import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { finalizeImport } from "../../../src/worker/import-state";
import { db } from "../../../src/lib/db";

async function createImport(status: string): Promise<number> {
  const record = await db.import.create({
    data: {
      kind: "import",
      totalItems: 2,
      status: "processing",
      updatedAt: new Date(),
    },
  });
  return record.id;
}

describe("finalizeImport", () => {
  it("completed — есть хотя бы один created/updated/skipped", async () => {
    const importId = await createImport("processing");
    await db.importItem.createMany({
      data: [
        { importId, url: `https://example.com/${randomUUID()}`, source: "mattel", status: "created", productId: 1 },
        { importId, url: `https://example.com/${randomUUID()}`, source: "mattel", status: "skipped", productId: 2 },
      ],
    });

    const status = await finalizeImport(importId);
    expect(status).toBe("completed");
    expect((await db.import.findUniqueOrThrow({ where: { id: importId } })).status).toBe("completed");
  });

  it("failed — все элементы failed", async () => {
    const importId = await createImport("processing");
    await db.importItem.createMany({
      data: [
        { importId, url: `https://example.com/${randomUUID()}`, source: "mattel", status: "failed" },
        { importId, url: `https://example.com/${randomUUID()}`, source: "mattel", status: "failed", error: "епсе" },
      ],
    });

    const status = await finalizeImport(importId);
    expect(status).toBe("failed");
    expect((await db.import.findUniqueOrThrow({ where: { id: importId } })).status).toBe("failed");
  });

  it("updated считается успехом", async () => {
    const importId = await createImport("processing");
    await db.importItem.createMany({
      data: [
        { importId, url: `https://example.com/${randomUUID()}`, source: "mattel", status: "updated", productId: 5 },
      ],
    });
    const status = await finalizeImport(importId);
    expect(status).toBe("completed");
  });
});
