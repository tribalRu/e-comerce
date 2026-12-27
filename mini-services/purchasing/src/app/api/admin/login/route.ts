import { NextResponse } from "next/server";
import { isAdminConfigured, createAdminSessionToken, ADMIN_COOKIE } from "@/lib/admin-auth";

export async function POST(request: Request) {
  if (!isAdminConfigured()) {
    return NextResponse.json({ error: "Admin not configured" }, { status: 503 });
  }
  const form = await request.formData();
  const password = String(form.get("password") ?? "");
  if (password !== process.env.ADMIN_PASSWORD) {
    return NextResponse.json({ error: "Invalid password" }, { status: 401 });
  }
  const token = createAdminSessionToken();
  if (!token) {
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
  const response = NextResponse.json({ ok: true });
  response.cookies.set(ADMIN_COOKIE, token, {
    httpOnly: true,
    sameSite: "strict",
    path: "/",
    maxAge: ADMIN_SESSION_TTL_SECONDS,
  });
  return response;
}
