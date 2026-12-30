import http from "node:http";
import type { Server } from "node:net";

/**
 * Поддельный voice-to-text сайдкар для контрактных тестов сайта.
 *
 * HTTP-сервер на 127.0.0.1 отвечает на POST /transcribe заданным ответом
 * (статус, тело, задержка) и запоминает входящие запросы — тесты проверяют,
 * что аудио и язык дошли до сайдкара, а ошибки корректно маппятся.
 */

export interface FakeVoiceRequest {
  method: string;
  path: string;
  contentType: string;
  body: string;
}

export class FakeVoice {
  private readonly server: Server;
  private response: { status: number; body: unknown } = {
    status: 200,
    body: { text: "Кукла Барби, розовая.", language: "ru" },
  };
  private delayMs = 0;
  private readonly requests: FakeVoiceRequest[] = [];

  constructor(server: Server) {
    this.server = server;
  }

  static async start(): Promise<FakeVoice> {
    const server = http.createServer();
    const fake = new FakeVoice(server);

    server.on("request", async (request, response) => {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk as Buffer);
      const body = Buffer.concat(chunks).toString("utf8");
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      const method = request.method ?? "GET";

      fake.requests.push({
        method,
        path: url.pathname,
        contentType: request.headers["content-type"] ?? "",
        body,
      });

      if (url.pathname !== "/transcribe" || method !== "POST") {
        respondJson(response, 404, { error: { code: "not_found", message: "Маршрут не найден" } });
        return;
      }
      if (fake.delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, fake.delayMs));
      }
      respondJson(response, fake.response.status, fake.response.body);
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    return fake;
  }

  get url(): string {
    const address = this.server.address();
    if (!address || typeof address === "string") throw new Error("FakeVoice не запущен");
    return `http://127.0.0.1:${address.port}`;
  }

  setResponse(body: unknown, options?: { status?: number; delayMs?: number }): void {
    this.response = { status: options?.status ?? 200, body };
    this.delayMs = options?.delayMs ?? 0;
  }

  getRequests(): FakeVoiceRequest[] {
    return [...this.requests];
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve, reject) =>
      this.server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

function respondJson(response: http.ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  response.writeHead(status, {
    "content-type": "application/json",
    "content-length": String(Buffer.byteLength(text)),
  });
  response.end(text);
}
