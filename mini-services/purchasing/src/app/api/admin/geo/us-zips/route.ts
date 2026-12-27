// GET /api/admin/geo/us-zips?state=DE&city=Hockessin — ZIP-коды города США
// (Zippopotam.us, без ключа). При отсутствии данных — пустой список.

import { NextResponse, type NextRequest } from "next/server";
import { adminReadGuard, NO_STORE } from "@/lib/route-helpers";
import { fetchUsZips } from "@/lib/geo-us";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const denied = adminReadGuard(request);
  if (denied) return denied;

  const state = request.nextUrl.searchParams.get("state") ?? "";
  const city = request.nextUrl.searchParams.get("city") ?? "";
  if (city.trim().length < 2) return NextResponse.json({ zips: [] }, NO_STORE);
  try {
    const zips = await fetchUsZips(state, city);
    return NextResponse.json({ zips }, NO_STORE);
  } catch (error) {
    console.error("GET /api/admin/geo/us-zips:", error);
    return NextResponse.json({ zips: [] }, NO_STORE);
  }
}
