// Сканы перевозчика по трек-номеру через universal-parcel-scraper.
// Тяжёлый пакет запускается отдельным процессом (bun scripts/carrier-track.ts),
// чтобы не попадать в сборку Next.js; результат пишется в события доставки
// (source = "carrier") и синхронизирует даты заказа/отправки.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { db } from "@/lib/db";
import { notFound } from "@/lib/errors";
import { normalizeTrackNumber } from "@/lib/carrier-detection";
import { reconcileOrderInTx } from "@/lib/delivery-reconcile";

const SCRIPT_TIMEOUT_MS = Number(process.env.CARRIER_TRACK_TIMEOUT_MS ?? "6000") || 6000;
const SYNC_TTL_MS = Number(process.env.CARRIER_SYNC_INTERVAL_MS ?? "300000") || 300000;

const PROVIDER_CARRIER_NAMES: Record<string, string> = {
  ups: "UPS",
  fedex: "FedEx",
  usps: "USPS",
  dhl: "DHL",
  ontrac: "OnTrac",
  lasership: "OnTrac",
  evri: "Evri",
  hermes: "Evri",
  veho: "Veho",
  amazon: "Amazon Logistics",
  royalmail: "Royal Mail",
};

export interface CarrierSyncResult {
  ok: boolean;
  eventsCount: number;
  skipped?: boolean;
  unavailable?: string;
  error?: string;
}

interface ScraperPayload {
  ok: boolean;
  kind?: string;
  message?: string;
  carrier?: string;
  source?: string;
  stage?: string;
  events?: Array<{
    description?: string;
    location?: string;
    stage?: string;
    instant?: string;
  }>;
}

function mapStage(stage: string): string | null {
  switch (stage.trim().toLowerCase()) {
    case "delivered":
      return "delivered";
    case "out_for_delivery":
      return "out_for_delivery";
    case "in_transit":
    case "transit":
      return "in_transit";
    case "pre_transit":
    case "registered":
    case "label_created":
    case "information_received":
      return "shipped";
    case "exception":
    case "failed_attempt":
    case "delayed":
      return "exception";
    case "returned":
      return "returned";
    default:
      return null;
  }
}

function purchasingDir(): string {
  const cwd = process.cwd();
  if (existsSync(path.join(cwd, "scripts", "carrier-track.mjs"))) return cwd;
  const nested = path.join(cwd, "mini-services", "purchasing");
  if (existsSync(path.join(nested, "scripts", "carrier-track.mjs"))) return nested;
  return cwd;
}

function runScraper(trackNumber: string): Promise<ScraperPayload> {
  const dir = purchasingDir();
  // Собираем путь в рантайме: Turbopack при сборке пытается трактовать
  // строковые аргументы запуска node-скрипта как импортируемые модули.
  const dot = String.fromCharCode(46);
  const script = [dir, "scripts", `carrier-track${dot}mjs`].join(path.sep);
  const args = [script, trackNumber];
  return new Promise((resolve) => {
    const child = spawn("node", args, {
      cwd: dir,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (payload: ScraperPayload) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(payload);
    };
    const timer = setTimeout(() => {
      child.kill();
      finish({ ok: false, kind: "error", message: "timeout" });
    }, SCRIPT_TIMEOUT_MS);
    child.stdout.on("data", (chunk: Buffer) => {
      if (stdout.length < 8 * 1024 * 1024) stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      if (stderr.length < 8192) stderr += chunk.toString("utf8");
    });
    child.on("error", (error) => {
      finish({ ok: false, kind: "error", message: error.message });
    });
    child.on("close", () => {
      if (settled) return;
      try {
        finish(JSON.parse(stdout.trim()) as ScraperPayload);
      } catch {
        console.error("carrier-track: некорректный ответ скрипта", stderr);
        finish({ ok: false, kind: "error", message: "Некорректный ответ скрипта" });
      }
    });
  });
}

const lastSync = new Map<string, number>();

export async function syncOrderCarrierTracking(
  orderId: string,
  options: { force?: boolean } = {},
): Promise<CarrierSyncResult> {
  const order = await db.purchaseOrder.findUnique({
    where: { id: orderId },
    select: { id: true, status: true, shippedAt: true, receivedAt: true },
  });
  if (!order) throw notFound("ORDER_NOT_FOUND", "Заказ поставщику не найден");

  const shipment = await db.shipment.findFirst({
    where: { purchaseOrderId: orderId, trackNumber: { not: "" } },
    orderBy: { createdAt: "desc" },
    select: { id: true, trackNumber: true, carrier: true },
  });
  if (!shipment) return { ok: true, eventsCount: 0 };

  const normalized = normalizeTrackNumber(shipment.trackNumber);
  if (!normalized) return { ok: true, eventsCount: 0 };

  const cacheKey = `${orderId}:${normalized}`;
  const last = lastSync.get(cacheKey);
  if (!options.force && last && Date.now() - last < SYNC_TTL_MS) {
    return { ok: true, eventsCount: 0, skipped: true };
  }
  lastSync.set(cacheKey, Date.now());

  const payload = await runScraper(normalized);
  if (!payload.ok) {
    console.error("carrier-track:", normalized, payload.kind, payload.message);
    return { ok: true, eventsCount: 0, unavailable: payload.kind ?? "error" };
  }

  const mapped: Array<{ status: string; description: string; occurredAt: Date }> = [];
  for (const raw of payload.events ?? []) {
    const status = mapStage(raw.stage ?? "");
    const occurredAt = raw.instant ? new Date(raw.instant) : null;
    if (!status || !occurredAt || Number.isNaN(occurredAt.getTime())) continue;
    const parts = [raw.description?.trim() ?? ""];
    if (raw.location?.trim()) parts.push(raw.location.trim());
    mapped.push({
      status,
      description: parts.filter(Boolean).join(" — "),
      occurredAt,
    });
  }
  if (mapped.length === 0) return { ok: true, eventsCount: 0 };

  const carrierName =
    shipment.carrier.trim() ||
    PROVIDER_CARRIER_NAMES[(payload.carrier ?? "").trim().toLowerCase()] ||
    payload.carrier?.trim() ||
    "";

  await db.$transaction(async (tx) => {
    await tx.orderDeliveryEvent.deleteMany({
      where: { purchaseOrderId: orderId, source: "carrier", trackingNumber: normalized },
    });
    let index = 0;
    for (const event of mapped) {
      index += 1;
      await tx.orderDeliveryEvent.create({
        data: {
          purchaseOrderId: orderId,
          source: "carrier",
          status: event.status,
          description: event.description,
          trackingNumber: normalized,
          carrier: carrierName,
          occurredAt: event.occurredAt,
          dedupeKey: `carrier:${orderId}:${normalized}:${index}`,
        },
      });
    }
    if (!shipment.carrier.trim() && carrierName) {
      await tx.shipment.update({
        where: { id: shipment.id },
        data: { carrier: carrierName },
      });
    }
    await reconcileOrderInTx(tx, orderId, {
      status: order.status,
      shippedAt: order.shippedAt,
      receivedAt: order.receivedAt,
    });
  });

  return { ok: true, eventsCount: mapped.length };
}
