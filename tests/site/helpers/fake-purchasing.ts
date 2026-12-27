// Фейковый сервис закупок для тестов сайта: HTTP на 127.0.0.1,
// отвечает через handler и записывает запросы (для проверки подписи и query).

import http from "node:http";
import type { AddressInfo } from "node:net";

export interface FakePurchasingRequest {
  method: string;
  path: string;
  headers: http.IncomingHttpHeaders;
}

export interface FakePurchasingResponse {
  status?: number;
  body: unknown;
}

export interface FakePurchasing {
  url: string;
  requests: FakePurchasingRequest[];
  close: () => void;
}

export async function startFakePurchasing(
  handler: (request: FakePurchasingRequest) => FakePurchasingResponse,
): Promise<FakePurchasing> {
  const requests: FakePurchasingRequest[] = [];
  const server = http.createServer((request, response) => {
    const entry: FakePurchasingRequest = {
      method: request.method ?? "",
      path: request.url ?? "",
      headers: request.headers,
    };
    requests.push(entry);
    const result = handler(entry);
    response.statusCode = result.status ?? 200;
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify(result.body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, requests, close: () => server.close() };
}
