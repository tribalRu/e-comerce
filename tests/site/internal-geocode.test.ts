// Внутренний геокодер (orders → сайт): подпись, валидация и мягкие ошибки.

import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { signInternal } from "./helpers/sign-internal";
import { POST } from "@/app/api/internal/geocode/route";

const PATH = "/api/internal/geocode";

function request(body: unknown, signed = true): NextRequest {
  return new NextRequest(new URL(PATH, "http://127.0.0.1:3000"), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(signed ? signInternal("POST", PATH, body) : {}),
    },
    body: JSON.stringify(body),
  });
}

/** Ответ Яндекс Геокодера с одним объектом. */
function yandexResponse(): unknown {
  return {
    response: {
      GeoObjectCollection: {
        featureMember: [
          {
            GeoObject: {
              Point: { pos: "37.617635 55.755814" },
              metaDataProperty: {
                GeocoderMetaData: {
                  precision: "exact",
                  Address: {
                    Components: [
                      { kind: "country", name: "Россия" },
                      { kind: "province", name: "Москва" },
                      { kind: "locality", name: "Москва" },
                    ],
                  },
                },
              },
            },
          },
        ],
      },
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("POST /api/internal/geocode", () => {
  it("без подписи → 401", async () => {
    const response = await POST(request({ query: "Москва" }, false));
    expect(response.status).toBe(401);
  });

  it("пустой query → 400", async () => {
    const response = await POST(request({ query: "  " }));
    expect(response.status).toBe(400);
  });

  it("ключ геокодера не настроен → 503", async () => {
    const response = await POST(request({ query: "Москва" }));
    expect(response.status).toBe(503);
  });

  it("находит адрес: координаты и город в ответе", async () => {
    vi.stubEnv("YANDEX_GEOCODER_API_KEY", "test-key");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(yandexResponse()), { status: 200 })),
    );

    const response = await POST(request({ query: "Москва, Тверская 1" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      found: true,
      lat: 55.755814,
      lon: 37.617635,
      city: "Москва",
      regionOptions: [],
    });
  });

  it("адрес не найден → 200 { found: false }", async () => {
    vi.stubEnv("YANDEX_GEOCODER_API_KEY", "test-key");
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ response: { GeoObjectCollection: { featureMember: [] } } }),
            { status: 200 },
          ),
      ),
    );

    const response = await POST(request({ query: "несуществующий адрес" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ found: false });
  });

  it("ошибка геокодера → 502", async () => {
    vi.stubEnv("YANDEX_GEOCODER_API_KEY", "test-key");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("error", { status: 500 })),
    );

    const response = await POST(request({ query: "Москва" }));
    expect(response.status).toBe(502);
  });
});
