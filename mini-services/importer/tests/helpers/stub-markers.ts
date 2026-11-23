// Маркеры для заглушки (зеркало логики mini-services/importer/src/lib/scrapers/stub.ts).
export const STUB_MARKERS = {
  failInvalid: "fail-invalid",
  failRatelimit: "fail-ratelimit",
  fail5xx: "fail-5xx",
  noPrice: "no-price",
  slow: "slow",
  refreshNewPrice: "refresh-new-price",
  refreshNewImages: "refresh-new-images",
} as const;
