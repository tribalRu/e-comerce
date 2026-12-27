// GET /api/admin/delivery-terms/lookup?city=... - область по городу
// из геокодера сайта (как в форме адреса ЛК).

import { NextResponse, type NextRequest } from "next/server";
import { isAdminRequest } from "@/lib/admin-auth";
import { isAdminAllowed, publicEdgeNotFound } from "@/lib/access-control";
import { lookupRegionViaSite } from "@/lib/site-client";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  if (!isAdminAllowed(request)) return publicEdgeNotFound();
  if (!isAdminRequest(request)) {
    return NextResponse.json(
      { error: "Требуется авторизация администратора" },
      { status: 401 },
    );
  }

  const city = (request.nextUrl.searchParams.get("city") ?? "").trim().slice(0, 200);
  if (city.length < 2) {
    return NextResponse.json(
      { found: false, region: "", regionOptions: [] },
      { headers: { "cache-control": "no-store" } },
    );
  }

  const place = await lookupRegionViaSite(city);
  if (!place) {
    return NextResponse.json(
      { found: false, region: "", regionOptions: [] },
      { headers: { "cache-control": "no-store" } },
    );
  }
  return NextResponse.json(
    { found: true, ...place },
    { headers: { "cache-control": "no-store" } },
  );
}
