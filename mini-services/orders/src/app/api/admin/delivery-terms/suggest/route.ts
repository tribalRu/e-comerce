// GET /api/admin/delivery-terms/suggest?kind=region|city&query=... -
// подсказки области/города из Яндекс Геосаджеста (через сайт).

import { NextResponse, type NextRequest } from "next/server";
import { isAdminRequest } from "@/lib/admin-auth";
import { isAdminAllowed, publicEdgeNotFound } from "@/lib/access-control";
import { suggestPlacesViaSite } from "@/lib/site-client";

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

  const params = request.nextUrl.searchParams;
  const kind = params.get("kind");
  const query = (params.get("query") ?? "").trim().slice(0, 200);
  if (kind !== "region" && kind !== "city") {
    return NextResponse.json({ error: "Неверный тип подсказок" }, { status: 400 });
  }
  if (query.length < 2) {
    return NextResponse.json(
      { suggestions: [] },
      { headers: { "cache-control": "no-store" } },
    );
  }

  const suggestions = await suggestPlacesViaSite(query, kind);
  return NextResponse.json(
    { suggestions },
    { headers: { "cache-control": "no-store" } },
  );
}
