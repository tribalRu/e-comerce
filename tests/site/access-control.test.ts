// Политика доступа к внутренним интерфейсам сайта (админка, /api/internal/*).
//
// Решение «пускать запрос или нет» принимает окружение, а не код:
//   ADMIN_EXTERNAL_ACCESS — block (по умолчанию) | allow
//   ADMIN_TRUSTED_IPS    — белый список IP/CIDR, которым админка доступна всегда
//   PUBLIC_HOSTNAMES      — имена хоста публичной витрины
//
// Модульные тесты проверяют сами правила; поведение маршрутов — в этом же
// файле ниже (проверка через настоящие route handlers).

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import {
  ADMIN_EXTERNAL_ACCESS_ENV,
  ADMIN_TRUSTED_IPS_ENV,
  PUBLIC_HOSTNAMES_ENV,
  clientIp,
  isAdminAllowed,
  isTrustedIp,
  nearestProxyIp,
} from "@/lib/access-control";
import { POST as login } from "@/app/api/admin/login/route";
import { GET as session } from "@/app/api/admin/session/route";
import { GET as images } from "@/app/api/images/route";
import { POST as createProduct } from "@/app/api/products/route";
import { POST as lookup } from "@/app/api/internal/catalog/lookup/route";
import { signInternal } from "./helpers/sign-internal";

const ORIGINAL_EXTERNAL_ACCESS = process.env[ADMIN_EXTERNAL_ACCESS_ENV];
const ORIGINAL_TRUSTED_IPS = process.env[ADMIN_TRUSTED_IPS_ENV];
const ORIGINAL_PUBLIC_HOSTNAMES = process.env[PUBLIC_HOSTNAMES_ENV];

afterEach(() => {
  if (ORIGINAL_EXTERNAL_ACCESS === undefined) delete process.env[ADMIN_EXTERNAL_ACCESS_ENV];
  else process.env[ADMIN_EXTERNAL_ACCESS_ENV] = ORIGINAL_EXTERNAL_ACCESS;
  if (ORIGINAL_TRUSTED_IPS === undefined) delete process.env[ADMIN_TRUSTED_IPS_ENV];
  else process.env[ADMIN_TRUSTED_IPS_ENV] = ORIGINAL_TRUSTED_IPS;
  if (ORIGINAL_PUBLIC_HOSTNAMES === undefined) delete process.env[PUBLIC_HOSTNAMES_ENV];
  else process.env[PUBLIC_HOSTNAMES_ENV] = ORIGINAL_PUBLIC_HOSTNAMES;
});

/** Внешний запрос: как его видит Cloudflare. */
function externalRequest(ip = "203.0.113.10"): Request {
  return new Request("https://zetashop.top/", {
    headers: { "cf-connecting-ip": ip, host: "zetashop.top" },
  });
}

/** Запрос из локальной сети напрямую к origin'у. */
function lanRequest(): Request {
  return new Request("http://192.168.1.119:3000/", { headers: { host: "192.168.1.119:3000" } });
}

describe("IP клиента", () => {
  it("CF-Connecting-IP важнее остальных заголовков", () => {
    const request = new Request("https://zetashop.top/", {
      headers: {
        "cf-connecting-ip": "203.0.113.10",
        "x-real-ip": "198.51.100.5",
        "x-forwarded-for": "192.0.2.7",
      },
    });
    expect(clientIp(request)).toBe("203.0.113.10");
  });

  it("X-Real-IP используется, если CF-Connecting-IP нет", () => {
    const request = new Request("https://zetashop.top/", {
      headers: { "x-real-ip": "198.51.100.5", "x-forwarded-for": "192.0.2.7" },
    });
    expect(clientIp(request)).toBe("198.51.100.5");
  });

  it("первый элемент X-Forwarded-For — IP клиента", () => {
    const request = new Request("https://zetashop.top/", {
      headers: { "x-forwarded-for": "192.0.2.7, 203.0.113.10" },
    });
    expect(clientIp(request)).toBe("192.0.2.7");
  });

  it("без заголовков прокси IP неизвестен", () => {
    expect(clientIp(new Request("http://192.168.1.119:3000/"))).toBeNull();
  });

  it("IPv4-mapped IPv6 приводится к обычному IPv4", () => {
    const request = new Request("https://zetashop.top/", {
      headers: { "cf-connecting-ip": "::ffff:203.0.113.10" },
    });
    expect(clientIp(request)).toBe("203.0.113.10");
  });
});

describe("адрес ближайшего прокси", () => {
  it("X-Real-IP важнее X-Forwarded-For: его подставляет сам прокси", () => {
    const request = new Request("https://zetashop.top/", {
      headers: { "x-real-ip": "198.51.100.5", "x-forwarded-for": "192.0.2.7" },
    });
    expect(nearestProxyIp(request)).toBe("198.51.100.5");
  });

  it("без X-Real-IP берётся последний элемент X-Forwarded-For", () => {
    const request = new Request("https://zetashop.top/", {
      headers: { "x-forwarded-for": "192.0.2.7, 198.51.100.5" },
    });
    expect(nearestProxyIp(request)).toBe("198.51.100.5");
  });

  it("без заголовков прокси адрес неизвестен", () => {
    expect(nearestProxyIp(new Request("http://192.168.1.119:3000/"))).toBeNull();
  });
});

describe("белый список доверенных адресов", () => {
  it("точный IP из списка → доверенный", () => {
    process.env[ADMIN_TRUSTED_IPS_ENV] = "203.0.113.10";
    expect(isTrustedIp(externalRequest("203.0.113.10"))).toBe(true);
  });

  it("IPv4-CIDR: адрес внутри сети → доверенный", () => {
    process.env[ADMIN_TRUSTED_IPS_ENV] = "203.0.113.0/24";
    expect(isTrustedIp(externalRequest("203.0.113.55"))).toBe(true);
  });

  it("IPv4-CIDR: адрес вне сети → не доверенный", () => {
    process.env[ADMIN_TRUSTED_IPS_ENV] = "203.0.113.0/24";
    expect(isTrustedIp(externalRequest("203.0.114.55"))).toBe(false);
  });

  it("пустой список → никто не доверенный", () => {
    process.env[ADMIN_TRUSTED_IPS_ENV] = "";
    expect(isTrustedIp(externalRequest())).toBe(false);
  });

  it("список с мусором и пустыми элементами разбирается без ошибок", () => {
    process.env[ADMIN_TRUSTED_IPS_ENV] = " , мусор , 203.0.113.10 , ";
    expect(isTrustedIp(externalRequest("203.0.113.10"))).toBe(true);
    expect(isTrustedIp(externalRequest("203.0.113.11"))).toBe(false);
  });

  it("IPv4-mapped IPv6 совпадает с обычным IPv4 в списке", () => {
    process.env[ADMIN_TRUSTED_IPS_ENV] = "203.0.113.10";
    expect(isTrustedIp(externalRequest("::ffff:203.0.113.10"))).toBe(true);
  });

  it("IPv4-CIDR: последний адрес сети (/24) входит в сеть", () => {
    process.env[ADMIN_TRUSTED_IPS_ENV] = "203.0.113.0/24";
    expect(isTrustedIp(externalRequest("203.0.113.255"))).toBe(true);
  });

  it("CIDR с неверным префиксом игнорируется (опечатка не расширяет доступ)", () => {
    process.env[ADMIN_TRUSTED_IPS_ENV] = "203.0.113.0/24oops";
    expect(isTrustedIp(externalRequest("203.0.113.55"))).toBe(false);
  });

  it("пробелы вокруг элементов списка не мешают", () => {
    process.env[ADMIN_TRUSTED_IPS_ENV] = " 203.0.113.10 , 198.51.100.5 ";
    expect(isTrustedIp(externalRequest("203.0.113.10"))).toBe(true);
    expect(isTrustedIp(externalRequest("198.51.100.5"))).toBe(true);
  });
});

describe("режим доступа к админке", () => {
  it("по умолчанию внешний запрос запрещён", () => {
    delete process.env[ADMIN_EXTERNAL_ACCESS_ENV];
    expect(isAdminAllowed(externalRequest())).toBe(false);
  });

  it("по умолчанию запрос из LAN разрешён", () => {
    delete process.env[ADMIN_EXTERNAL_ACCESS_ENV];
    expect(isAdminAllowed(lanRequest())).toBe(true);
  });

  it("ADMIN_EXTERNAL_ACCESS=allow → внешний запрос разрешён", () => {
    process.env[ADMIN_EXTERNAL_ACCESS_ENV] = "allow";
    expect(isAdminAllowed(externalRequest())).toBe(true);
  });

  it("доверенный адрес разрешён и в режиме block", () => {
    process.env[ADMIN_EXTERNAL_ACCESS_ENV] = "block";
    process.env[ADMIN_TRUSTED_IPS_ENV] = "203.0.113.0/24";
    expect(isAdminAllowed(externalRequest("203.0.113.55"))).toBe(true);
  });

  it("недоверенный адрес в режиме block запрещён", () => {
    process.env[ADMIN_EXTERNAL_ACCESS_ENV] = "block";
    process.env[ADMIN_TRUSTED_IPS_ENV] = "203.0.113.0/24";
    expect(isAdminAllowed(externalRequest("203.0.114.55"))).toBe(false);
  });

  it("значение режима читается с пробелами и в любом регистре", () => {
    process.env[ADMIN_EXTERNAL_ACCESS_ENV] = " ALLOW ";
    expect(isAdminAllowed(externalRequest())).toBe(true);
  });

  it("пустой PUBLIC_HOSTNAMES не отключает проверку публичного имени хоста", () => {
    delete process.env[ADMIN_EXTERNAL_ACCESS_ENV];
    process.env[PUBLIC_HOSTNAMES_ENV] = "";
    const request = new Request("https://zetashop.top/", { headers: { host: "zetashop.top" } });
    expect(isAdminAllowed(request)).toBe(false);
  });
});

// Ниже — поведение настоящих маршрутов: политику проверяем через них.

const ORIGIN = "http://localhost:3000";
const EDGE = { "cf-connecting-ip": "203.0.113.10" };
const DOMAIN_HOST = { host: "zetashop.top" };

function routeRequest(url: string, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(url, { headers });
}

function jsonRequest(url: string, body: unknown, headers: Record<string, string>): NextRequest {
  return new NextRequest(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

describe("публичный периметр: админка не существует", () => {
  it("POST /api/admin/login через Cloudflare → 404", async () => {
    const response = await login(
      jsonRequest(`${ORIGIN}/api/admin/login`, { password: "test-admin-password" }, {
        origin: ORIGIN,
        host: "localhost:3000",
        ...EDGE,
      })
    );
    expect(response.status).toBe(404);
  });

  it("POST /api/admin/login по домену магазина → 404", async () => {
    const response = await login(
      jsonRequest(`${ORIGIN}/api/admin/login`, { password: "test-admin-password" }, {
        origin: ORIGIN,
        ...DOMAIN_HOST,
      })
    );
    expect(response.status).toBe(404);
  });

  it("POST /api/admin/login с публичным X-Forwarded-For → 404", async () => {
    const response = await login(
      jsonRequest(`${ORIGIN}/api/admin/login`, { password: "test-admin-password" }, {
        origin: ORIGIN,
        host: "192.168.1.119:3000",
        "x-forwarded-for": "203.0.113.10",
      })
    );
    expect(response.status).toBe(404);
  });

  it("GET /api/admin/session через Cloudflare → 404", async () => {
    const response = await session(routeRequest(`${ORIGIN}/api/admin/session`, EDGE));
    expect(response.status).toBe(404);
  });

  it("GET /api/images через Cloudflare → 404", async () => {
    const response = await images(routeRequest(`${ORIGIN}/api/images`, EDGE));
    expect(response.status).toBe(404);
  });

  it("POST /api/products через Cloudflare → 404", async () => {
    const response = await createProduct(
      jsonRequest(`${ORIGIN}/api/products`, { name: "x" }, {
        origin: ORIGIN,
        host: "localhost:3000",
        ...EDGE,
      })
    );
    expect(response.status).toBe(404);
  });

  it("внутренний API каталога через Cloudflare → 404 (даже с верной подписью)", async () => {
    const body = { sourceUrl: "https://amazon.com/dp/B-EDGE-1", sourceSite: "amazon" };
    const response = await lookup(
      new Request(new URL("/api/internal/catalog/lookup", ORIGIN), {
        method: "POST",
        headers: { "content-type": "application/json", ...EDGE, ...signInternal("POST", "/api/internal/catalog/lookup", body) },
        body: JSON.stringify(body),
      })
    );
    expect(response.status).toBe(404);
  });
});

describe("публичное имя хоста: админка не существует", () => {
  it("запрос к домену магазина → 404", async () => {
    const response = await session(routeRequest(`${ORIGIN}/api/admin/session`, DOMAIN_HOST));
    expect(response.status).toBe(404);
  });

  it("X-Forwarded-Host с доменом магазина → 404", async () => {
    const response = await session(
      routeRequest(`${ORIGIN}/api/admin/session`, {
        host: "192.168.1.119:3000",
        "x-forwarded-host": "zetashop.top",
      })
    );
    expect(response.status).toBe(404);
  });

  it("внутренний API по домену магазина → 404", async () => {
    const body = { sourceUrl: "https://amazon.com/dp/B-EDGE-2", sourceSite: "amazon" };
    const response = await lookup(
      new Request(new URL("/api/internal/catalog/lookup", ORIGIN), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...DOMAIN_HOST,
          ...signInternal("POST", "/api/internal/catalog/lookup", body),
        },
        body: JSON.stringify(body),
      })
    );
    expect(response.status).toBe(404);
  });
});

describe("режим allow: админка доступна снаружи, но с авторизацией", () => {
  beforeEach(() => {
    process.env[ADMIN_EXTERNAL_ACCESS_ENV] = "allow";
  });

  it("GET /api/admin/session → 200 { admin: false }", async () => {
    const response = await session(routeRequest(`${ORIGIN}/api/admin/session`, EDGE));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ admin: false });
  });

  it("POST /api/admin/login с неверным паролем → 401 (не 404)", async () => {
    const response = await login(
      jsonRequest(`${ORIGIN}/api/admin/login`, { password: "wrong" }, {
        origin: ORIGIN,
        host: "localhost:3000",
        ...EDGE,
      })
    );
    expect(response.status).toBe(401);
  });

  it("GET /api/images без админской cookie → 401 (не 404)", async () => {
    const response = await images(routeRequest(`${ORIGIN}/api/images`, EDGE));
    expect(response.status).toBe(401);
  });

  it("POST /api/products без админской cookie → 401 (не 404)", async () => {
    const response = await createProduct(
      jsonRequest(`${ORIGIN}/api/products`, { name: "x" }, {
        origin: ORIGIN,
        host: "localhost:3000",
        ...EDGE,
      })
    );
    expect(response.status).toBe(401);
  });

  it("внутренний API каталога остаётся закрытым → 404", async () => {
    const body = { sourceUrl: "https://amazon.com/dp/B-EDGE-3", sourceSite: "amazon" };
    const response = await lookup(
      new Request(new URL("/api/internal/catalog/lookup", ORIGIN), {
        method: "POST",
        headers: { "content-type": "application/json", ...EDGE, ...signInternal("POST", "/api/internal/catalog/lookup", body) },
        body: JSON.stringify(body),
      })
    );
    expect(response.status).toBe(404);
  });
});

describe("доверенный адрес: админка доступна в режиме block", () => {
  beforeEach(() => {
    process.env[ADMIN_EXTERNAL_ACCESS_ENV] = "block";
    process.env[ADMIN_TRUSTED_IPS_ENV] = "203.0.113.0/24";
  });

  it("GET /api/admin/session с доверенного IP → 200 { admin: false }", async () => {
    const response = await session(
      routeRequest(`${ORIGIN}/api/admin/session`, { "cf-connecting-ip": "203.0.113.55" })
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ admin: false });
  });

  it("POST /api/admin/login с доверенного IP → 401 на неверный пароль (не 404)", async () => {
    const response = await login(
      jsonRequest(`${ORIGIN}/api/admin/login`, { password: "wrong" }, {
        origin: ORIGIN,
        host: "localhost:3000",
        "cf-connecting-ip": "203.0.113.55",
      })
    );
    expect(response.status).toBe(401);
  });

  it("с недоверенного IP → 404", async () => {
    const response = await session(
      routeRequest(`${ORIGIN}/api/admin/session`, { "cf-connecting-ip": "203.0.114.55" })
    );
    expect(response.status).toBe(404);
  });
});

describe("прямой доступ из LAN: поведение прежнее", () => {
  const LAN = "http://192.168.1.119:3000";

  it("GET /api/admin/session по внутреннему адресу → 200 { admin: false }", async () => {
    const response = await session(routeRequest(`${LAN}/api/admin/session`, { host: "192.168.1.119:3000" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ admin: false });
  });

  it("GET /api/images без админской cookie → 401", async () => {
    const response = await images(routeRequest(`${LAN}/api/images`, { host: "192.168.1.119:3000" }));
    expect(response.status).toBe(401);
  });

  it("POST /api/admin/login с неверным паролем → 401", async () => {
    const response = await login(
      jsonRequest(`${LAN}/api/admin/login`, { password: "wrong" }, {
        origin: LAN,
        host: "192.168.1.119:3000",
      })
    );
    expect(response.status).toBe(401);
  });
});
