import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { readSignedBody } from "../../src/lib/internal-auth";

export interface RecordedRequest {
  method: string;
  path: string;
  headers: IncomingMessage["headers"];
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
  respond(path: string, route: Route): void;
  close(): Promise<void>;
}

/**
 * Локальный HTTP-мок для unit-тестов. Поднимается на 127.0.0.1 — единственная
 * сеть, разрешённая сетевым guard из setup.ts.
 */
export async function startMockServer(options: { verify?: boolean } = {}): Promise<MockServer> {
  const requests: RecordedRequest[] = [];
  const routes = new Map<string, Route>();
  const server: Server = createServer(async (request: IncomingMessage, response: ServerResponse) => {
    const pathname = new URL(request.url ?? "/", "http://mock").pathname;
    requests.push({ method: request.method ?? "GET", path: request.url ?? "/", headers: request.headers });

    const route: Route =
      routes.get(pathname) ?? {
        status: 404,
        body: "not found",
        headers: { "content-type": "text/plain" },
      };

    if (mock.verify) {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(Buffer.from(chunk));
      const body = Buffer.concat(chunks);
      const headers = new Headers(request.headers as unknown as Record<string, string>);
      const result = await readSignedBody(
        new Request(`http://mock${request.url ?? "/"}`, {
          method: request.method ?? "GET",
          headers,
          body: request.method === "GET" || request.method === "HEAD" ? undefined : body,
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

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("mock server did not bind");

  const mock: MockServer = {
    url: `http://127.0.0.1:${address.port}`,
    verify: options.verify ?? false,
    requests,
    respond: (path, route) => {
      routes.set(path, route);
    },
    close: () => new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))),
  };

  return mock;
}

export const MockServer = { start: startMockServer };
