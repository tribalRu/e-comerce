// Политика доступа к внутренним интерфейсам сайта (админка, /api/internal/*).
//
// Решение «пускать запрос или нет» принимает окружение, а не код:
//
//   ADMIN_EXTERNAL_ACCESS — block (по умолчанию) | allow
//       allow: админка доступна с любого адреса (пароль, CSRF и лимит входа
//       продолжают работать); block: админка только из локальной сети.
//
//   ADMIN_TRUSTED_IPS — список IP или CIDR через запятую (203.0.113.0/24).
//       Адреса из списка получают админку независимо от режима.
//
//   PUBLIC_HOSTNAMES — имена хоста публичной витрины через запятую.
//       Запрос к такому имени считается внешним.
//
// Публичным запрос считается тот, у которого есть признак внешнего периметра:
//   1) заголовок CF-Connecting-IP (Cloudflare выставляет его всегда);
//   2) имя хоста из PUBLIC_HOSTNAMES — защита от прямого обращения к origin'у
//      в обход Cloudflare с правильным Host;
//   3) публичный IP последнего участника цепочки (X-Forwarded-For /
//      X-Real-IP) — клиент пришёл из интернета, а не из LAN.
//
// IP клиента (для белого списка и лимита входа) берётся по стандартной цепочке
// CF-Connecting-IP → X-Real-IP → первый элемент X-Forwarded-For.
//
// ВАЖНО: белый список доверенных адресов опирается на заголовки, которые
// выставляет прокси. Пока origin доступен из интернета напрямую, такой заголовок
// можно подделать — список доверенных тогда не граница, а удобство. Границей
// он становится после правила WAN «443/80 только с IP Cloudflare».

import { NextResponse } from "next/server";

/** Заголовок Cloudflare с реальным IP клиента. */
export const CF_CONNECTING_IP_HEADER = "cf-connecting-ip";

/** Переменная окружения со списком публичных имён хоста через запятую. */
export const PUBLIC_HOSTNAMES_ENV = "PUBLIC_HOSTNAMES";

/** Переменная окружения с режимом доступа к админке: block | allow. */
export const ADMIN_EXTERNAL_ACCESS_ENV = "ADMIN_EXTERNAL_ACCESS";

/** Переменная окружения со списком доверенных IP/CIDR через запятую. */
export const ADMIN_TRUSTED_IPS_ENV = "ADMIN_TRUSTED_IPS";

/** Имена хоста магазина — публичные по умолчанию (переопределяются env). */
const DEFAULT_PUBLIC_HOSTNAMES = "zetashop.top,www.zetashop.top";

/** Отрезает порт и приводит значение к нижнему регистру. */
function hostOnly(value: string): string {
  const host = value.trim().toLowerCase();
  if (host.startsWith("[")) {
    const end = host.indexOf("]");
    return end === -1 ? host : host.slice(1, end);
  }
  // IPv6 без порта содержит несколько двоеточий — порт отбрасывать нельзя.
  if ((host.match(/:/g) ?? []).length > 1) return host;
  const colon = host.indexOf(":");
  return colon === -1 ? host : host.slice(0, colon);
}

function publicHostnames(): string[] {
  const configured = process.env[PUBLIC_HOSTNAMES_ENV]?.trim();
  const list = configured ? configured : DEFAULT_PUBLIC_HOSTNAMES;
  return list
    .split(",")
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean);
}

/** Имена хоста, по которым пришёл запрос (Host и X-Forwarded-Host). */
function requestHosts(request: Request): string[] {
  const values = [
    request.headers.get("host"),
    request.headers.get("x-forwarded-host"),
  ];
  return values
    .flatMap((value) => (value ? value.split(",") : []))
    .map(hostOnly)
    .filter(Boolean);
}

/** IPv4-mapped IPv6 (::ffff:192.168.1.15) — это обычный IPv4-адрес. */
function normalizeIp(ip: string): string {
  return ip.startsWith("::ffff:") ? ip.slice(7) : ip;
}

/** IP клиента по стандартной цепочке заголовков прокси. */
export function clientIp(request: Request): string | null {
  const connecting = request.headers.get(CF_CONNECTING_IP_HEADER)?.trim();
  if (connecting) return normalizeIp(hostOnly(connecting));

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return normalizeIp(hostOnly(realIp));

  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return normalizeIp(hostOnly(first));
  }
  return null;
}

/**
 * Адрес ближайшего прокси: X-Real-IP подставляет сам прокси (nginx — $remote_addr),
 * поэтому клиент его не выбирает. Используется для лимита попыток входа:
 * подмена CF-Connecting-IP не должна выдавать новую попытку.
 */
export function nearestProxyIp(request: Request): string | null {
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return normalizeIp(hostOnly(realIp));

  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const last = forwarded.split(",").at(-1)?.trim();
    if (last) return normalizeIp(hostOnly(last));
  }
  return null;
}

/** IP последнего участника цепочки прокси: его задаёт ближайший к origin прокси. */
function proxiedClientIp(request: Request): string | null {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const last = forwarded.split(",").at(-1)?.trim();
    if (last) return hostOnly(last);
  }
  const realIp = request.headers.get("x-real-ip");
  return realIp ? hostOnly(realIp) : null;
}

/** Частный адрес — значит клиент в LAN. */
function isPrivateIp(ip: string): boolean {
  const normalized = normalizeIp(ip);
  if (normalized === "::1" || normalized.startsWith("fc") || normalized.startsWith("fd")) {
    return true;
  }
  const parts = normalized.split(".").map((part) => Number.parseInt(part, 10));
  if (parts.length !== 4 || parts.some((part) => !Number.isFinite(part))) return false;
  const [a, b] = parts;
  return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

/** Запрос пришёл с публичного периметра. */
export function isPublicEdgeRequest(request: Request): boolean {
  if (request.headers.get(CF_CONNECTING_IP_HEADER)) return true;

  const names = publicHostnames();
  if (requestHosts(request).some((host) => names.includes(host))) return true;

  const proxied = proxiedClientIp(request);
  return proxied !== null && !isPrivateIp(proxied);
}

/** Разрешён ли доступ к админке с этого запроса. */
export function isAdminAllowed(request: Request): boolean {
  const mode = (process.env[ADMIN_EXTERNAL_ACCESS_ENV] ?? "block").trim().toLowerCase();
  if (mode === "allow") return true;
  if (isTrustedIp(request)) return true;
  return !isPublicEdgeRequest(request);
}

/** Адрес клиента входит в белый список доверенных (точное совпадение или CIDR). */
export function isTrustedIp(request: Request): boolean {
  const ip = clientIp(request);
  if (!ip) return false;

  const configured = process.env[ADMIN_TRUSTED_IPS_ENV] ?? "";
  for (const raw of configured.split(",")) {
    const entry = raw.trim().toLowerCase();
    if (!entry) continue;
    if (entry.includes("/")) {
      if (matchesCidr(ip, entry)) return true;
    } else if (entry === ip) {
      return true;
    }
  }
  return false;
}

/** Совпадение IPv4-адреса с сетью CIDR (a.b.c.d/nn). */
function matchesCidr(ip: string, cidr: string): boolean {
  const [network, prefixRaw = ""] = cidr.split("/");
  // Префикс строго цифры: иначе опечатка («/24oops») тихо расширила бы доступ.
  if (!/^\d{1,2}$/.test(prefixRaw)) return false;
  const prefix = Number.parseInt(prefixRaw, 10);
  if (prefix > 32) return false;

  const address = ipv4ToNumber(ip);
  const net = ipv4ToNumber(network);
  if (address === null || net === null) return false;

  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return ((address & mask) >>> 0) === ((net & mask) >>> 0);
}

function ipv4ToNumber(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    const octet = Number.parseInt(part, 10);
    if (!Number.isInteger(octet) || octet < 0 || octet > 255) return null;
    value = value * 256 + octet;
  }
  return value >>> 0;
}

/** Ответ 404 для публичного периметра. */
export function publicEdgeNotFound(): NextResponse {
  return NextResponse.json(
    { error: "Не найдено" },
    { status: 404, headers: { "cache-control": "no-store" } }
  );
}
