// Запрос истории сканов у перевозчика через universal-parcel-scraper.
// Запуск: node scripts/carrier-track.mjs <trackingNumber>
// Пакет под PolyForm Noncommercial; автор дал разрешение использовать его
// для этого магазина (свои посылки, внутренние инструменты, без перепродажи).

import dns from "node:dns";

// Некоторые DNS-фильтры отдают 0.0.0.0 для трекинг-доменов перевозчиков
// (например, webtrack.ontrac.com). При таком ответе резолвим через
// Cloudflare DNS-over-HTTPS.
const originalLookup = dns.lookup;
const lookupCache = new Map();

async function dohLookup(hostname) {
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
    const body = await response.json();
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

dns.lookup = function patchedLookup(hostname, options, callback) {
  const optionsArg =
    typeof options === "function" ? {} : (options ?? {});
  const cb = typeof options === "function" ? options : callback;

  const finish = (found, fallbackErr, fallbackAddress, fallbackFamily) => {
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

  originalLookup.call(dns, hostname, optionsArg, (err, address, family) => {
    const first =
      typeof address === "string"
        ? address
        : Array.isArray(address) && address[0] && typeof address[0] === "object"
          ? String(address[0].address ?? "")
          : "";
    if (!err && first && first !== "0.0.0.0" && first !== "::") {
      finish(null, null, address, family);
      return;
    }
    void dohLookup(hostname).then((found) => {
      if (found) lookupCache.set(hostname, found);
      finish(found, err, address, family);
    });
  });
};

const number = (process.argv[2] ?? "").trim();
if (!number) {
  console.log(JSON.stringify({ ok: false, kind: "bad_request", message: "no number" }));
  process.exit(0);
}

try {
  const { createTracker } = await import("universal-parcel-scraper/node");
  const tracker = createTracker();
  const out = await tracker.track({ number });
  const rawEvents = out.result?.events ?? [];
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
  const hint = error?.hint?.kind ?? "error";
  const message = error instanceof Error ? error.message : String(error);
  console.log(JSON.stringify({ ok: false, kind: hint, message }));
  process.exit(0);
}
