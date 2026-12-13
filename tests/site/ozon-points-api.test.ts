// Точки Ozon для карты: города, фильтр по городу и скрытие негеокодированных.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { GET } from "@/app/api/ozon-points/route";

const names: string[] = [];
let stamp = 0;

function request(query: string) {
  return new NextRequest(`http://localhost:3000/api/ozon-points?${query}`);
}

beforeAll(async () => {
  stamp = Date.now();
  const rows = [
    { city: `Тестоград-${stamp}`, technicalName: `T1-${stamp}`, lat: 59.9, lon: 30.3 },
    { city: `Тестоград-${stamp}`, technicalName: `T2-${stamp}`, lat: null, lon: null },
    { city: `Тестогорск-${stamp}`, technicalName: `T3-${stamp}`, lat: 55.7, lon: 37.6 },
  ];
  for (const row of rows) {
    await db.ozonPoint.create({
      data: {
        technicalName: row.technicalName,
        address: "ул. Тестовая, 1",
        city: row.city,
        region: "Тестовая область",
        lat: row.lat,
        lon: row.lon,
        geocodeFailed: row.lat === null,
      },
    });
    names.push(row.technicalName);
  }
});

afterAll(async () => {
  await db.ozonPoint.deleteMany({ where: { technicalName: { in: names } } });
});

describe("GET /api/ozon-points", () => {
  it("cities=1 отдаёт города только с координатами", async () => {
    const response = await GET(request("cities=1"));
    expect(response.status).toBe(200);
    const data = (await response.json()) as {
      cities: { city: string; count: number }[];
    };
    const city = data.cities.find((item) => item.city.startsWith("Тестоград-"));
    const other = data.cities.find((item) => item.city.startsWith("Тестогорск-"));
    // В Тестограде два адреса, но один без координат - считается один
    expect(city?.count).toBe(1);
    expect(other?.count).toBe(1);
  });

  it("city=... отдаёт точки города с координатами", async () => {
    const data = (await (await GET(request("cities=1"))).json()) as {
      cities: { city: string }[];
    };
    const city = data.cities.find((item) => item.city.startsWith("Тестоград-"))?.city;
    const response = await GET(request(`city=${encodeURIComponent(city ?? "")}`));
    expect(response.status).toBe(200);
    const points = (await response.json()) as {
      points: { technicalName: string; lat: number; approx: boolean }[];
    };
    expect(points.points.map((point) => point.technicalName)).toEqual([`T1-${stamp}`]);
    expect(points.points[0].lat).toBe(59.9);
  });

  it("без city и cities=1 → 400", async () => {
    expect((await GET(request(""))).status).toBe(400);
  });
});
