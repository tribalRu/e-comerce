import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import type { LookupFunction } from "node:net";
import { isIP } from "node:net";
import { Agent, request, type Dispatcher } from "undici";
import { env } from "../env";

/**
 * Загрузка изображения с защитой от SSRF.
 *
 * IP-литералы проверяются до соединения (connect.lookup для них не
 * вызывается). Для доменов проверка идёт в lookup самого undici Agent:
 * резолвятся все адреса, и соединение разрешается только с проверенным.
 *
 * Вызов downloadImage без явного dispatcher создаёт временный Agent и
 * закрывает его. processImages передаёт общий Agent на весь товар.
 */

export const IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const IMAGE_FILE_TIMEOUT_MS = 30_000;
export const IMAGE_ITEM_BUDGET_MS = 90_000;
export const IMAGE_MAX_REDIRECTS = 3;

export const IMAGE_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const SSRF_MARKER = "IMAGE_SSRF_BLOCKED";

export type DownloadFailureReason =
  | "invalid_url"
  | "unsupported_protocol"
  | "ssrf_blocked"
  | "dns_error"
  | "network"
  | "timeout"
  | `http_${number}`
  | "too_many_redirects"
  | "too_large"
  | "non_image_content_type"
  | "missing_content_type_invalid_body"
  | "unsupported_format"
  | "blocked_html";

export class ImageDownloadError extends Error {
  readonly reason: DownloadFailureReason;
  /** Content-Type ответа (без параметров) для лога; undefined, если заголовка нет. */
  readonly contentType?: string;

  constructor(
    reason: DownloadFailureReason,
    message: string,
    options?: ErrorOptions & { contentType?: string },
  ) {
    super(message, options);
    this.name = "ImageDownloadError";
    this.reason = reason;
    this.contentType = options?.contentType;
  }
}

export interface DownloadImageOptions {
  /** Origin страницы товара, без path/query. */
  referer: string;
  allowPrivateHosts?: boolean;
  /** Общий Agent (создаётся в processImages) или тестовый dispatcher. */
  dispatcher?: Dispatcher;
  /** Для тестов: подменяемый DNS-резолвер. */
  resolver?: AddressResolver;
  /** Общий дедлайн товара, epoch ms. */
  deadline?: number;
  /** Таймаут одного файла; в тестах можно уменьшить. */
  fileTimeoutMs?: number;
}

export interface DownloadedImage {
  buffer: Buffer;
  contentType: string;
  finalUrl: string;
}

export type AddressResolver = (
  hostname: string,
) => Promise<LookupAddress[]>;

export async function downloadImage(
  rawUrl: string,
  options: DownloadImageOptions,
): Promise<DownloadedImage> {
  const allowPrivate = options.allowPrivateHosts ?? env.IMAGE_ALLOW_PRIVATE_HOSTS;
  const deadline = options.deadline ?? Date.now() + IMAGE_ITEM_BUDGET_MS;
  const fileTimeout = options.fileTimeoutMs ?? IMAGE_FILE_TIMEOUT_MS;
  const ownAgent = options.dispatcher
    ? null
    : createImageAgent(allowPrivate, options.resolver);

  try {
    let current = assertSafeHttpUrl(rawUrl, allowPrivate);

    for (let redirects = 0; ; redirects += 1) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new ImageDownloadError("timeout", "превышен общий бюджет загрузки товара");
      }

      const timeout = Math.min(fileTimeout, remaining);
      let response: Dispatcher.ResponseData;

      try {
        response = await request(current, {
          method: "GET",
          dispatcher: ownAgent ?? options.dispatcher,
          headers: {
            "user-agent": IMAGE_USER_AGENT,
            referer: options.referer,
            accept: "image/*",
          },
          headersTimeout: timeout,
          bodyTimeout: timeout,
          signal: AbortSignal.timeout(timeout),
        });
      } catch (error) {
        throw classifyRequestError(error);
      }

      if (response.statusCode >= 300 && response.statusCode < 400) {
        const location = headerValue(response.headers.location);
        const contentType = normalizeContentType(
          headerValue(response.headers["content-type"]),
        );
        await bodyDump(response.body);

        if (!location) {
          throw new ImageDownloadError(
            `http_${response.statusCode}`,
            `HTTP ${response.statusCode} без Location`,
            { contentType: contentType || undefined },
          );
        }

        if (redirects >= IMAGE_MAX_REDIRECTS) {
          throw new ImageDownloadError(
            "too_many_redirects",
            `больше ${IMAGE_MAX_REDIRECTS} редиректов`,
            { contentType: contentType || undefined },
          );
        }

        current = assertSafeHttpUrl(
          new URL(location, current).toString(),
          allowPrivate,
        );
        continue;
      }

      if (response.statusCode !== 200) {
        const contentType = normalizeContentType(
          headerValue(response.headers["content-type"]),
        );
        await bodyDump(response.body);
        throw new ImageDownloadError(
          `http_${response.statusCode}`,
          `HTTP ${response.statusCode}`,
          { contentType: contentType || undefined },
        );
      }

      const contentType = normalizeContentType(
        headerValue(response.headers["content-type"]),
      );
      const kind = classifyContentType(contentType);

      // Явный не-image тип (включая text/html и image/svg+xml) отклоняем
      // независимо от тела. Читаем начало только чтобы отличить HTML-заглушку
      // (защита/ошибка) от прочего не-image ответа.
      if (kind === "non_image") {
        const prefix = await readPrefix(response.body, 4096);

        if (looksLikeHtml(prefix)) {
          throw new ImageDownloadError(
            "blocked_html",
            `сервер вернул HTML вместо изображения (Content-Type: ${contentTypeLabel(contentType)})`,
            { contentType: contentType || undefined },
          );
        }

        throw new ImageDownloadError(
          "non_image_content_type",
          `недопустимый Content-Type: ${contentTypeLabel(contentType)}`,
          { contentType: contentType || undefined },
        );
      }

      const buffer = await readBodyLimited(
        response.body,
        deadline,
        contentType || undefined,
      );
      const format = detectImageFormat(buffer);

      if (!format) {
        if (looksLikeHtml(buffer)) {
          throw new ImageDownloadError(
            "blocked_html",
            `сервер вернул HTML вместо изображения (Content-Type: ${contentTypeLabel(contentType)})`,
            { contentType: contentType || undefined },
          );
        }

        if (kind === "missing") {
          throw new ImageDownloadError(
            "missing_content_type_invalid_body",
            `Content-Type отсутствует, сигнатура не jpeg/png/webp/gif/avif`,
            { contentType: undefined },
          );
        }

        throw new ImageDownloadError(
          "unsupported_format",
          `сигнатура файла не совпадает с jpeg/png/webp/gif/avif (Content-Type: ${contentTypeLabel(contentType)})`,
          { contentType: contentType || undefined },
        );
      }

      return { buffer, contentType, finalUrl: current.toString() };
    }
  } finally {
    // У Agent в некоторых рантаймах (Bun) нет close: соединение закроется само.
    // Без ?.() исключение из finally затирало бы уже успешный результат.
    try {
      await ownAgent?.close?.();
    } catch {
      // Сокеты всё равно закроются при завершении процесса.
    }
  }
}

/** Agent с проверкой адресов в connect.lookup (защита от DNS rebinding). */
export function createImageAgent(
  allowPrivateHosts: boolean,
  resolver: AddressResolver = defaultResolver,
): Agent {
  return new Agent({
    connect: {
      lookup: createSafeLookup(allowPrivateHosts, resolver),
      timeout: 10_000,
    },
    keepAliveTimeout: 2_000,
    keepAliveMaxTimeout: 10_000,
  });
}

export function createSafeLookup(
  allowPrivateHosts: boolean,
  resolver: AddressResolver = defaultResolver,
): LookupFunction {
  return (hostname, lookupOptions, callback) => {
    resolver(hostname)
      .then((addresses) => {
        if (addresses.length === 0) {
          throw new ImageDownloadError(
            "dns_error",
            `DNS не вернул адресов для ${hostname}`,
          );
        }

        if (!allowPrivateHosts) {
          const forbidden = addresses.find((entry) =>
            isForbiddenAddress(entry.address),
          );
          if (forbidden) {
            throw new ImageDownloadError(
              "ssrf_blocked",
              `${SSRF_MARKER}: ${hostname} резолвится в запрещённый адрес ${forbidden.address}`,
            );
          }
        }

        if (lookupOptions.all) {
          callback(null, addresses);
          return;
        }

        const family =
          typeof lookupOptions.family === "number" ? lookupOptions.family : 0;
        const chosen =
          addresses.find((entry) => entry.family === family) ?? addresses[0];

        callback(null, chosen.address, chosen.family);
      })
      .catch((error: unknown) => {
        callback(error instanceof Error ? error : new Error(String(error)), "", 4);
      });
  };
}

async function defaultResolver(hostname: string): Promise<LookupAddress[]> {
  try {
    const addresses = await new Promise<LookupAddress[]>((resolve, reject) => {
      dnsLookup(hostname, { all: true, verbatim: true }, (error, result) => {
        if (error) {
          reject(error);
          return;
        }

        resolve(result as LookupAddress[]);
      });
    });

    return addresses;
  } catch (error) {
    throw new ImageDownloadError(
      "dns_error",
      `не удалось разрешить ${hostname}`,
      { cause: error },
    );
  }
}

/** Проверка URL до соединения: протокол, localhost и IP-литералы. */
export function assertSafeHttpUrl(rawUrl: string, allowPrivateHosts = false): URL {
  let url: URL;

  try {
    url = new URL(rawUrl);
  } catch (error) {
    throw new ImageDownloadError("invalid_url", "некорректный URL изображения", {
      cause: error,
    });
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ImageDownloadError(
      "unsupported_protocol",
      `недопустимый протокол: ${url.protocol}`,
    );
  }

  if (url.username || url.password) {
    throw new ImageDownloadError("invalid_url", "URL с учётными данными запрещён");
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();

  if (allowPrivateHosts) return url;

  if (hostname === "localhost" || hostname.endsWith(".localhost")) {
    throw new ImageDownloadError("ssrf_blocked", `${SSRF_MARKER}: localhost запрещён`);
  }

  if (isIP(hostname) !== 0 && isForbiddenAddress(hostname)) {
    throw new ImageDownloadError(
      "ssrf_blocked",
      `${SSRF_MARKER}: адрес ${hostname} запрещён`,
    );
  }

  return url;
}

/** Приватные, loopback, link-local, CGNAT, метаданные и зарезервированные адреса. */
export function isForbiddenAddress(address: string): boolean {
  const value = address.replace(/^\[|\]$/g, "").replace(/%.*$/, "").toLowerCase();
  const version = isIP(value);

  if (version === 4) return isForbiddenIPv4(value);
  if (version === 6) return isForbiddenIPv6(value);

  return true;
}

function isForbiddenIPv4(value: string): boolean {
  const parts = value.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return true;
  }

  const [a, b] = parts;

  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224
  );
}

function isForbiddenIPv6(value: string): boolean {
  const bytes = ipv6ToBytes(value);
  if (!bytes) return true;

  // IPv4-mapped: ::ffff:a.b.c.d и ::ffff:7f00:1.
  const mapped =
    bytes.slice(0, 10).every((byte) => byte === 0) &&
    bytes[10] === 0xff &&
    bytes[11] === 0xff;

  if (mapped) {
    return isForbiddenIPv4(bytes.slice(12).join("."));
  }

  const loopback = bytes.slice(0, 15).every((byte) => byte === 0) && bytes[15] === 1;
  if (loopback) return true;

  if (bytes.every((byte) => byte === 0)) return true;

  // fc00::/7 — unique local.
  if ((bytes[0] & 0xfe) === 0xfc) return true;

  // fe80::/10 — link-local.
  if (bytes[0] === 0xfe && (bytes[1] & 0xc0) === 0x80) return true;

  return false;
}

function ipv6ToBytes(value: string): number[] | null {
  let input = value;
  const zoneIndex = input.indexOf("%");
  if (zoneIndex !== -1) input = input.slice(0, zoneIndex);

  const halves = input.split("::");
  if (halves.length > 2) return null;

  const parseGroups = (part: string): string[] =>
    part.length === 0 ? [] : part.split(":");

  const head = parseGroups(halves[0] ?? "");
  const tail = halves.length === 2 ? parseGroups(halves[1]) : [];

  const groups: string[] = [...head];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 2) {
    if (missing < 0) return null;
    groups.push(...Array<string>(missing).fill("0"));
  }
  groups.push(...tail);

  if (groups.length !== 8) return null;

  const bytes: number[] = [];

  for (let index = 0; index < groups.length; index += 1) {
    const group = groups[index];

    if (group.includes(".")) {
      if (index !== groups.length - 1) return null;
      const octets = group.split(".").map(Number);
      if (
        octets.length !== 4 ||
        octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)
      ) {
        return null;
      }
      bytes.push(...octets);
      continue;
    }

    if (!/^[0-9a-f]{1,4}$/i.test(group)) return null;
    const number = Number.parseInt(group, 16);
    bytes.push(number >> 8, number & 0xff);
  }

  return bytes.length === 16 ? bytes : null;
}

function normalizeContentType(value: string | string[] | undefined): string {
  return headerValue(value).split(";")[0].trim().toLowerCase();
}

type ContentTypeKind = "image" | "generic" | "missing" | "non_image";

/**
 * image/* — проверяем magic bytes; octet-stream и отсутствие заголовка —
 * только при совпадении magic bytes; всё остальное, включая svg, — отказ.
 */
function classifyContentType(contentType: string): ContentTypeKind {
  if (!contentType) return "missing";

  if (
    contentType === "application/octet-stream" ||
    contentType === "binary/octet-stream"
  ) {
    return "generic";
  }

  if (contentType.startsWith("image/") && contentType !== "image/svg+xml") {
    return "image";
  }

  return "non_image";
}

function contentTypeLabel(contentType: string): string {
  return contentType ? JSON.stringify(contentType.slice(0, 120)) : "отсутствует";
}

/** Первые байты ответа для отличия HTML-заглушки; тело затем закрывается. */
async function readPrefix(
  body: Dispatcher.ResponseData["body"],
  limit: number,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;

  try {
    for await (const chunk of body) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      chunks.push(buffer);
      total += buffer.length;
      if (total >= limit) break;
    }
  } catch {
    // Оборванное тело — для префикса это не важно.
  } finally {
    body.destroy();
  }

  return Buffer.concat(chunks).subarray(0, limit);
}

/** HTML-страница (защита, ошибка прокси), а не SVG и не картинка. */
function looksLikeHtml(buffer: Buffer): boolean {
  const head = buffer
    .subarray(0, 512)
    .toString("utf8")
    .replace(/^\uFEFF/, "")
    .trimStart()
    .toLowerCase();

  return (
    head.startsWith("<!doctype html") ||
    head.startsWith("<html") ||
    head.startsWith("<head") ||
    head.startsWith("<body") ||
    head.startsWith("<meta") ||
    head.startsWith("<!--")
  );
}

function headerValue(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

async function readBodyLimited(
  body: Dispatcher.ResponseData["body"],
  deadline: number,
  contentType?: string,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;

  try {
    for await (const chunk of body) {
      if (Date.now() > deadline) {
        throw new ImageDownloadError("timeout", "превышен общий бюджет загрузки товара", {
          contentType,
        });
      }

      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buffer.length;

      if (total > IMAGE_MAX_BYTES) {
        throw new ImageDownloadError(
          "too_large",
          `файл больше ${Math.floor(IMAGE_MAX_BYTES / 1024 / 1024)} МБ`,
          { contentType },
        );
      }

      chunks.push(buffer);
    }
  } catch (error) {
    body.destroy();
    if (error instanceof ImageDownloadError) throw error;
    throw classifyRequestError(error);
  }

  return Buffer.concat(chunks);
}

async function bodyDump(body: Dispatcher.ResponseData["body"]): Promise<void> {
  try {
    await body.dump();
  } catch {
    // Тело уже могло быть закрыто.
  }
}

function classifyRequestError(error: unknown): ImageDownloadError {
  if (error instanceof ImageDownloadError) return error;

  if (isSsrfError(error)) {
    return new ImageDownloadError("ssrf_blocked", `${SSRF_MARKER}: соединение с запрещённым адресом`, {
      cause: error,
    });
  }

  const name = error instanceof Error ? error.name : "";
  const message = error instanceof Error ? error.message : String(error);
  const code = (error as NodeJS.ErrnoException | undefined)?.code ?? "";

  if (name === "AbortError" || name === "TimeoutError" || code === "UND_ERR_HEADERS_TIMEOUT" || code === "UND_ERR_BODY_TIMEOUT") {
    return new ImageDownloadError("timeout", "таймаут загрузки изображения", {
      cause: error,
    });
  }

  if (code === "ENOTFOUND" || code === "EAI_AGAIN") {
    return new ImageDownloadError("dns_error", "не удалось разрешить имя хоста", {
      cause: error,
    });
  }

  return new ImageDownloadError("network", `сетевая ошибка: ${message}`, {
    cause: error,
  });
}

function isSsrfError(error: unknown, depth = 0): boolean {
  if (depth > 5 || error === null || error === undefined) return false;
  if (error instanceof Error) {
    if (error.message.includes(SSRF_MARKER)) return true;
    return isSsrfError(error.cause, depth + 1);
  }
  return false;
}

/** Сигнатура файла: Content-Type может врать, байты — нет. */
export function detectImageFormat(
  buffer: Buffer,
): "jpeg" | "png" | "webp" | "gif" | "avif" | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "jpeg";
  }

  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return "png";
  }

  if (
    buffer.length >= 12 &&
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "webp";
  }

  if (buffer.length >= 6) {
    const header = buffer.toString("ascii", 0, 6);
    if (header === "GIF87a" || header === "GIF89a") return "gif";
  }

  if (
    buffer.length >= 12 &&
    buffer.toString("ascii", 4, 8) === "ftyp" &&
    ["avif", "avis"].includes(buffer.toString("ascii", 8, 12))
  ) {
    return "avif";
  }

  return null;
}
