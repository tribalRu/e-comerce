// Разбор писем магазинов (Amazon / Walmart / Target) в события доставки:
// определяем магазин, номер заказа, трек-номер, перевозчика и этап
// (отправлено / в пути-доставляется / доставлено).

import { detectCarrier } from "@/lib/carrier-detection";

export type RetailerId = "amazon" | "walmart" | "target";
export type DeliveryEventStatus = "shipped" | "out_for_delivery" | "delivered";

export interface ParsedRetailerMail {
  retailer: RetailerId;
  retailerName: string;
  orderNumber: string;
  trackingNumber: string;
  carrier: string;
  status: DeliveryEventStatus;
  description: string;
  occurredAt: Date;
}

export interface RetailerMailInput {
  from: string;
  subject: string;
  text: string;
  html?: string;
  date?: Date | null;
}

const ENTITY_MAP: Record<string, string> = {
  nbsp: " ",
  zwnj: " ",
  zwj: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  rsquo: "'",
  lsquo: "'",
  ldquo: '"',
  rdquo: '"',
  hellip: "…",
};

export function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => {
      const point = Number.parseInt(code, 16);
      return Number.isFinite(point) ? String.fromCodePoint(point) : " ";
    })
    .replace(/&#(\d+);/g, (_, code: string) => {
      const point = Number.parseInt(code, 10);
      return Number.isFinite(point) ? String.fromCodePoint(point) : " ";
    })
    .replace(/&([a-z]+);/gi, (match, name: string) => {
      const replacement = ENTITY_MAP[name.toLowerCase()];
      return replacement ?? match;
    });
}

function stripInvisible(value: string): string {
  return value
    .replace(/\p{Cf}/gu, " ")
    .replace(/\u034f/g, " ")
    .replace(/[\u2000-\u200f\u202a-\u202e\u2060-\u206f\ufeff\u00a0]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function htmlToText(html: string): string {
  const withoutHead = html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<head[\s\S]*?<\/head>/gi, " ");
  const text = withoutHead
    .replace(/<(?:br|hr)\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|tr|td|th|li|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  return stripInvisible(decodeHtmlEntities(text));
}

export function detectRetailer(from: string): RetailerId | null {
  const address = from.toLowerCase();
  if (address.includes("amazon.com")) return "amazon";
  if (address.includes("walmart.com")) return "walmart";
  if (address.includes("target.com")) return "target";
  return null;
}

export function retailerDisplayName(retailer: RetailerId): string {
  switch (retailer) {
    case "amazon":
      return "Amazon";
    case "walmart":
      return "Walmart";
    case "target":
      return "Target";
  }
}

function extractOrderNumber(retailer: RetailerId, combined: string): string {
  if (retailer === "amazon") {
    const amazon = combined.match(/\b\d{3}-\d{7}-\d{7}\b/);
    if (amazon) return amazon[0];
  }
  if (retailer === "walmart") {
    const walmart = combined.match(/\b\d{7}-\d{8}\b/);
    if (walmart) return walmart[0];
  }
  if (retailer === "target") {
    const target = combined.match(/(?:order\s*#?\s*:?\s*)(\d{9,})\b/i);
    if (target) return target[1];
  }
  const generic = combined.match(
    /order\s*(?:number|no\.?|#|№)?\s*:?\s*([0-9][0-9-]{6,}[0-9])/i,
  );
  return generic?.[1] ?? "";
}

function extractTrackingNumber(combined: string): string {
  const phrase =
    /(?:tracking\s*(?:#|number|no\.?|id)?\s*[:#-]?\s*|track\s+your\s+package\s*:?\s*)([0-9A-Z]{8,30})\b/gi;
  for (const match of combined.matchAll(phrase)) {
    const candidate = match[1].toUpperCase();
    const digits = candidate.replace(/\D/g, "").length;
    if (digits >= 6 && /^[0-9A-Z]+$/.test(candidate)) return candidate;
  }
  const known = combined.match(/\b(1Z[0-9A-Z]{16}|TB[ACM]\d{12}|TLMD\d{15})\b/);
  return known?.[1]?.toUpperCase() ?? "";
}

function extractCarrier(combined: string, trackingNumber: string): string {
  if (trackingNumber) {
    const detected = detectCarrier(trackingNumber);
    if (detected) return detected;
  }
  if (/united parcel service|\bUPS\b/i.test(combined)) return "UPS";
  if (/\bFedEx\b/i.test(combined)) return "FedEx";
  if (/\bUSPS\b|united states postal service/i.test(combined)) return "USPS";
  if (/\bDHL\b/i.test(combined)) return "DHL";
  if (/\bOnTrac\b/i.test(combined)) return "OnTrac";
  if (/\bVeho\b/i.test(combined)) return "Veho";
  if (/\bAmazon Logistics\b/i.test(combined)) return "Amazon Logistics";
  return "";
}

function detectStatus(
  retailer: RetailerId,
  subject: string,
  body: string,
): DeliveryEventStatus | null {
  const subjectLower = subject.toLowerCase();
  const bodyLower = body.toLowerCase();

  if (retailer === "amazon") {
    if (/^delivered\b/.test(subjectLower) || /your package was delivered/.test(bodyLower)) {
      return "delivered";
    }
    if (
      /^out for delivery/.test(subjectLower) ||
      /^arriving today/.test(subjectLower)
    ) {
      return "out_for_delivery";
    }
    if (/^shipped\b/.test(subjectLower) || /your package was shipped/.test(bodyLower)) {
      return "shipped";
    }
    return null;
  }

  if (retailer === "walmart") {
    if (/^arrived\b/.test(subjectLower) || /your package (?:has )?arrived/.test(bodyLower)) {
      return "delivered";
    }
    if (/your delivery was completed/.test(bodyLower)) return "delivered";
    if (/^shipped\b/.test(subjectLower) || /your package shipped/.test(bodyLower)) {
      return "shipped";
    }
    if (/out for delivery/.test(bodyLower)) return "out_for_delivery";
    return null;
  }

  // Target
  if (/has arrived/.test(subjectLower) || /an item from your order has arrived/.test(bodyLower)) {
    return "delivered";
  }
  if (/arrives today/.test(subjectLower) || /your order is out for delivery/.test(bodyLower)) {
    return "out_for_delivery";
  }
  if (/about to ship/.test(subjectLower) || /shipping label has been created/.test(bodyLower)) {
    return "shipped";
  }
  return null;
}

/**
 * Разбирает письмо магазина. Возвращает null для писем без события доставки
 * (маркетинг, подтверждения заказа и т.п.) или без заказа/трека.
 */
export function parseRetailerMail(input: RetailerMailInput): ParsedRetailerMail | null {
  const retailer = detectRetailer(input.from);
  if (!retailer) return null;

  const subject = stripInvisible(decodeHtmlEntities(input.subject ?? ""));
  const text = stripInvisible(decodeHtmlEntities(input.text ?? ""));
  const htmlText = input.html ? htmlToText(input.html) : "";
  const body = `${text}\n${htmlText}`;
  const combined = `${subject}\n${body}`;

  const status = detectStatus(retailer, subject, body);
  if (!status) return null;

  const orderNumber = extractOrderNumber(retailer, combined);
  const trackingNumber = extractTrackingNumber(combined);
  if (!orderNumber && !trackingNumber) return null;

  const carrier = extractCarrier(combined, trackingNumber);
  const date =
    input.date && !Number.isNaN(input.date.getTime()) ? input.date : new Date();

  return {
    retailer,
    retailerName: retailerDisplayName(retailer),
    orderNumber,
    trackingNumber,
    carrier,
    status,
    description: subject || `${retailerDisplayName(retailer)}: ${status}`,
    occurredAt: date,
  };
}
