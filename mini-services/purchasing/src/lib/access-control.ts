// Политика доступа к админке и внутреннему API сервиса закупок.
// Логика совпадает с mini-services/orders: публичный периметр (Cloudflare,
// публичный хост из PUBLIC_HOSTNAMES, публичный IP) не получает ни админку,
// ни внутренний HMAC-API; локальная сеть и доверенные IP (ADMIN_TRUSTED_IPS)
// работают как обычно, ADMIN_EXTERNAL_ACCESS=allow открывает админку всем.

import { NextResponse } from "next/server";

export const CF_CONNECTING_IP_HEADER = "cf-connecting-ip";
export const PUBLIC_HOSTNAMES_ENV = "PUBLIC_HOSTNAMES";
export const ADMIN_EXTERNAL_ACCESS_ENV = "ADMIN_EXTERNAL_ACCESS";
export const ADMIN_TRUSTED_IPS_ENV = "ADMIN_TRUSTED_IPS";

const DEFAULT_PUBLIC_HOSTNAMES = "zetashop.top,www.zetashop.top";

function hostOnly(value: string): string {
  const host = value.trim().toLowerCase();
  if (host.startsWith("[")) {
    const end = host.indexOf("]");
    return end === -1 ? host : host.slice(1, end);
  }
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

function requestHosts(request: Request): string[] {
  const values = [request.headers.get("host"), request.headers.get("x-forwarded-host")];
  return values
    .flatMap((value) => (value ? value.split(",") : []))
    .map(hostOnly)
    .filter(Boolean);
}

function normalizeIp(ip: string): string {
  return ip.startsWith("::ffff:") ? ip.slice(7) : ip;
}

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

function proxiedClientIp(request: Request): string | null {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const last = forwarded.split(",").at(-1)?.trim();
    if (last) return hostOnly(last);
  }
  const realIp = request.headers.get("x-real-ip");
  return realIp ? hostOnly(realIp) : null;
}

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

export function isPublicEdgeRequest(request: Request): boolean {
  if (request.headers.get(CF_CONNECTING_IP_HEADER)) return true;

  const names = publicHostnames();
  if (requestHosts(request).some((host) => names.includes(host))) return true;

  const proxied = proxiedClientIp(request);
  return proxied !== null && !isPrivateIp(proxied);
}

export function isAdminAllowed(request: Request): boolean {
  const mode = (process.env[ADMIN_EXTERNAL_ACCESS_ENV] ?? "block").trim().toLowerCase();
  if (mode === "allow") return true;
  if (isTrustedIp(request)) return true;
  return !isPublicEdgeRequest(request);
}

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

function matchesCidr(ip: string, cidr: string): boolean {
  const [network, prefixRaw = ""] = cidr.split("/");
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

export function publicEdgeNotFound(): NextResponse {
  return NextResponse.json(
    { error: "Не найдено" },
    { status: 404, headers: { "cache-control": "no-store" } },
  );
}
