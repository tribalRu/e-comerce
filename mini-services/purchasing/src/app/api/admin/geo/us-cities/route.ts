// GET /api/admin/geo/us-cities?q= — автоподсказки городов США для адреса форвардера.
// Внешние сервисы (Photon/Nominatim) опрашиваются с сервера; при их сбое
// возвращается пустой список, поле остаётся обычным вводом.

import { NextResponse, type NextRequest } from "next/server";
import { adminReadGuard, NO_STORE } from "@/lib/route-helpers";
import { searchUsCities } from "@/lib/geo-us";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const denied = adminReadGuard(request);
  if (denied) return denied;

  const query = request.nextUrl.searchParams.get("q")?.trim() ?? "";
  if (query.length < 2) return NextResponse.json({ suggestions: [] }, NO_STORE);
  try {
    const suggestions = await searchUsCities(query);
    return NextResponse.json({ suggestions }, NO_STORE);
  } catch (error) {
    console.error("GET /api/admin/geo/us-cities:", error);
    return NextResponse.json({ suggestions: [] }, NO_STORE);
  }
}
