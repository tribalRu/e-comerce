import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { readSignedBody } from "../../src/lib/internal-auth";

export interface RecordedRequest {
  method: string;
  path: string;
  headers: IncomingMessage["headers"];
  /** Тело запроса строкой — нужно для проверки JSON (например, имени модели). */
  body: string;
}

export interface Route {
  status?: number;
  headers?: Record<string, string>;
  body?: Buffer | string;
  delayMs?: number;
}

export interface MockServer {
  readonly url: string;
  /** Если true — верифицировать HMAC-подпись каждого запроса через readSignedBody. */
  verify: boolean;
  requests: RecordedRequest[];
  /**
   * Маршрут ответа на путь. Массив маршрутов — последовательность: ответы
   * выдаются по порядку, последний повторяется для дальнейших запросов.
   */
  respond(path: string, route: Route | Route[]): void;
  close(): Promise<void>;
}

// WHATWG «forbidden ports» — https://fetch.spec.whatwg.org/#forbidden-port —
// Node/undici отклоняет connect к ним с TypeError «bad port»; включает
// порты, попавшие в реальность на этом окружении: 4190, 6665–6669, 5060, 5061, 6566, 1719.
const FORBIDDEN_PORTS = new Set<number>([
  1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79,
  87, 95, 101, 102, 103, 104, 109, 110, 111, 113, 115, 117, 119, 123, 135, 137,
  139, 143, 161, 179, 389, 427, 465, 512, 513, 514, 515, 526, 530, 531, 532,
  540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993, 995, 1719, 1720, 1723,
  2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6697, 10080,
]);

function bindable(address: AddressInfo | string | null): address is AddressInfo {
  return (
    !!address &&
    typeof address !== "string" &&
    Number.isInteger(address.port) &&
    (address.port as number) > 0 &&
    !FORBIDDEN_PORTS.has(address.port as number)
  );
}

/** Поднимает сервер и возвращает валидный для fetch адрес; перепривязывает, пока порт запрещён. */
async function listenBound(server: Server): Promise<AddressInfo> {
  let address = server.address();
  for (let attempt = 0; attempt < 50 && !bindable(address); attempt += 1) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    address = server.address();
  }
  if (!bindable(address)) {
    throw new Error("mock server did not bind a valid port");
  }
  return address;
}

/** Локальный HTTP-мок для unit-тестов. Поднимается на 127.0.0.1 — единственная
 * сеть, разрешённая сетевым guard из setup.ts. */
export async function startMockServer(options: { verify?: boolean } = {}): Promise<MockServer> {
  const requests: RecordedRequest[] = [];
  const routes = new Map<string, Route[]>();
  const routeHits = new Map<string, number>();

  /** Маршрут для очередного запроса: последовательность либо её последний маршрут. */
  const nextRoute = (pathname: string): Route => {
    const sequence = routes.get(pathname);
    if (!sequence || sequence.length === 0) {
      return { status: 404, body: "not found", headers: { "content-type": "text/plain" } };
    }
    const hit = routeHits.get(pathname) ?? 0;
    routeHits.set(pathname, hit + 1);
    return sequence[Math.min(hit, sequence.length - 1)]!;
  };

  const server: Server = createServer(async (request: IncomingMessage, response: ServerResponse) => {
    const pathname = new URL(request.url ?? "/", "http://mock").pathname;
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const rawBody = Buffer.concat(chunks);
    requests.push({
      method: request.method ?? "GET",
      path: request.url ?? "/",
      headers: request.headers,
      body: rawBody.toString("utf8"),
    });

    const route = nextRoute(pathname);

    if (mock.verify) {
      const headers = new Headers(request.headers as unknown as Record<string, string>);
      const result = await readSignedBody(
        new Request(`http://mock${request.url ?? "/"}`, {
          method: request.method ?? "GET",
          headers,
          body: request.method === "GET" || request.method === "HEAD" ? undefined : rawBody,
        }),
      );
      if (!result.ok) {
        response.writeHead(result.response.status);
        response.end();
        return;
      }
    }

    if (route.delayMs) {
      await new Promise((resolve) => setTimeout(resolve, route.delayMs));
    }

    const buffer =
      route.body === undefined ? Buffer.alloc(0) : Buffer.isBuffer(route.body) ? route.body : Buffer.from(route.body);
    const headers: Record<string, number | string> = { "content-length": buffer.length, ...(route.headers ?? {}) };
    response.writeHead(route.status ?? 200, headers);
    response.end(buffer);
  });

  // Поднимаем сервер на первом валидном для fetch порту (перепривязка, если
  // OS выдал запрещённый порт — см. listenBound).
  const address = await listenBound(server);

  const mock: MockServer = {
    url: `http://127.0.0.1:${address.port}`,
    verify: options.verify ?? false,
    requests,
    respond: (path, route) => {
      routes.set(path, Array.isArray(route) ? [...route] : [route]);
      routeHits.set(path, 0);
    },
    close: () => new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))),
  };

  return mock;
}

export const MockServer = { start: startMockServer };
