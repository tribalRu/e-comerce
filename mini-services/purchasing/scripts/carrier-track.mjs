// Запрос истории сканов у перевозчика через universal-parcel-scraper.
// Запуск: node scripts/carrier-track.mjs <trackingNumber>
// Пакет под PolyForm Noncommercial; автор дал разрешение использовать его
// для этого магазина (свои посылки, внутренние инструменты, без перепродажи).

const number = (process.argv[2] ?? "").trim();
if (!number) {
  console.log(JSON.stringify({ ok: false, kind: "bad_request", message: "no number" }));
  process.exit(0);
}

try {
  const { createTracker } = await import("universal-parcel-scraper/node");
  const options = { env: process.env };
  if (process.env.FLARESOLVERR_URL) options.trawlUrl = process.env.FLARESOLVERR_URL.trim();
  if (process.env.TRACKING_CHROMIUM_PATH) {
    options.chromiumPath = process.env.TRACKING_CHROMIUM_PATH.trim();
  }
  const tracker = createTracker(options);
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
