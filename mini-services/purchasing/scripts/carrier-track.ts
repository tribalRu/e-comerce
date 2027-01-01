// Запрос истории сканов у перевозчика через universal-parcel-scraper.
// Запуск: bun scripts/carrier-track.ts <trackingNumber>
// Пакет под PolyForm Noncommercial; автор дал разрешение использовать его
// для этого магазина (свои посылки, внутренние инструменты, без перепродажи).

import dns from "node:dns";

// Некоторые DNS-фильтры отдают 0.0.0.0 для трекинг-доменов перевозчиков
// (например, webtrack.ontrac.com). При таком ответе резолвим через
// Cloudflare DNS-over-HTTPS.
const originalLookup = dns.lookup;
const lookupCache = new Map<string, { address: string; family: number }>();

async function dohLookup(hostname: string): Promise<{ address: string; family: number } | null> {
  if (
    hostname === "cloudflare-dns.com" ||
    /^(?:\d{1,3}\.){3}\d{1,3}$/.test(hostname) ||
    hostname.includes(":")
  ) {
    return null;
  }
  try {
    const response = await fetch(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(hostname)}&type=A`,
      {
        headers: { accept: "application/dns-json" },
        signal: AbortSignal.timeout(4000),
      },
    );
    if (!response.ok) return null;
    const body = (await response.json()) as {
      Answer?: Array<{ type?: number; data?: string }>;
    };
    const answer = (body.Answer ?? []).find(
      (record) =>
        record.type === 1 &&
        typeof record.data === "string" &&
        record.data !== "0.0.0.0",
    );
    if (!answer?.data) return null;
    return { address: answer.data, family: 4 };
  } catch {
    return null;
  }
}

type LookupCallback = (err: NodeJS.ErrnoException | null, address?: unknown, family?: number) => void;

(dns as unknown as { lookup: (...args: unknown[]) => void }).lookup = function patchedLookup(
  hostname: string,
  options?: unknown,
  callback?: unknown,
): void {
  const optionsArg =
    typeof options === "function"
      ? {}
      : ((options ?? {}) as { all?: boolean; family?: number });
  const cb = (typeof options === "function" ? options : callback) as LookupCallback;

  const finish = (
    found: { address: string; family: number } | null,
    fallbackErr?: NodeJS.ErrnoException | null,
    fallbackAddress?: unknown,
    fallbackFamily?: number,
  ) => {
    if (found) {
      if (optionsArg.all) cb(null, [{ address: found.address, family: found.family }]);
      else cb(null, found.address, found.family);
      return;
    }
    if (fallbackErr) {
      cb(fallbackErr);
      return;
    }
    if (optionsArg.all) cb(null, fallbackAddress);
    else cb(null, fallbackAddress, fallbackFamily);
  };

  const cached = lookupCache.get(hostname);
  if (cached) {
    finish(cached);
    return;
  }

  originalLookup.call(
    dns,
    hostname,
    optionsArg as dns.LookupOptions,
    (err: NodeJS.ErrnoException | null, address: unknown, family?: number) => {
      const first =
        typeof address === "string"
          ? address
          : Array.isArray(address) && address[0] && typeof address[0] === "object"
            ? String((address[0] as { address?: unknown }).address ?? "")
            : "";
      if (!err && first && first !== "0.0.0.0" && first !== "::") {
        finish(null, null, address, family);
        return;
      }
      void dohLookup(hostname).then((found) => {
        if (found) lookupCache.set(hostname, found);
        finish(found, err, address, family);
      });
    },
  );
};

const number = (process.argv[2] ?? "").trim();
if (!number) {
  console.log(JSON.stringify({ ok: false, kind: "bad_request", message: "no number" }));
  process.exit(0);
}

type ScraperEvent = {
  description?: unknown;
  location?: unknown;
  stage?: unknown;
  instant?: unknown;
  time?: unknown;
};

try {
  const { createTracker } = await import("universal-parcel-scraper/node");
  const tracker = createTracker();
  const out = await tracker.track({ number });
  const rawEvents = (out.result?.events ?? []) as ScraperEvent[];
  const events = rawEvents.map((event) => ({
    description: typeof event.description === "string" ? event.description : "",
    location: typeof event.location === "string" ? event.location : "",
    stage: typeof event.stage === "string" ? event.stage : "",
    instant:
      typeof event.instant === "string"
        ? event.instant
        : typeof event.time === "string"
          ? event.time
          : "",
  }));
  console.log(
    JSON.stringify({
      ok: true,
      carrier: out.carrier ?? "",
      source: out.source ?? "",
      stage: out.result?.current_stage ?? out.result?.status ?? "",
      events,
    }),
  );
  process.exit(0);
} catch (error) {
  const hint = (error as { hint?: { kind?: string } })?.hint?.kind ?? "error";
  const message = error instanceof Error ? error.message : String(error);
  console.log(JSON.stringify({ ok: false, kind: hint, message }));
  process.exit(0);
}
