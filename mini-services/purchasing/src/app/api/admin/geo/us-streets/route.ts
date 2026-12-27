// GET /api/admin/geo/us-streets?q=&city=&state= — автоподсказки строки 1
// адреса США для форвардера (Photon/Nominatim, без ключей). При сбое —
// пустой список, поле остаётся обычным вводом.

import { NextResponse, type NextRequest } from "next/server";
import { adminReadGuard, NO_STORE } from "@/lib/route-helpers";
import { searchUsStreets } from "@/lib/geo-us";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const denied = adminReadGuard(request);
  if (denied) return denied;

  const query = request.nextUrl.searchParams.get("q")?.trim() ?? "";
  const city = request.nextUrl.searchParams.get("city")?.trim() ?? "";
  const state = request.nextUrl.searchParams.get("state")?.trim() ?? "";
  if (query.length < 3) return NextResponse.json({ suggestions: [] }, NO_STORE);
  try {
    const suggestions = await searchUsStreets(query, city, state);
    return NextResponse.json({ suggestions }, NO_STORE);
  } catch (error) {
    console.error("GET /api/admin/geo/us-streets:", error);
    return NextResponse.json({ suggestions: [] }, NO_STORE);
  }
}
