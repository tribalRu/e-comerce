// Фейковый сервис заказов для тестов сайта: HTTP на 127.0.0.1,
// отвечает через handler и записывает все запросы (для проверки подписи
// и тела). Сетевой guard тестов пропускает localhost.

import http from "node:http";
import type { AddressInfo } from "node:net";

export interface FakeOrdersRequest {
  method: string;
  path: string;
  body: string;
  headers: http.IncomingHttpHeaders;
}

export interface FakeOrdersResponse {
  status?: number;
  body: unknown;
}

export interface FakeOrders {
  url: string;
  requests: FakeOrdersRequest[];
  close: () => void;
}

export async function startFakeOrders(
  handler: (request: FakeOrdersRequest) => FakeOrdersResponse,
): Promise<FakeOrders> {
  const requests: FakeOrdersRequest[] = [];
  const server = http.createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += String(chunk)));
    request.on("end", () => {
      const entry: FakeOrdersRequest = {
        method: request.method ?? "",
        path: request.url ?? "",
        body,
        headers: request.headers,
      };
      requests.push(entry);
      const result = handler(entry);
      response.statusCode = result.status ?? 200;
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify(result.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, requests, close: () => server.close() };
}
