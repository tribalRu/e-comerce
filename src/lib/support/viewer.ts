// Кто открыл чат поддержки: вошедший покупатель (сессия Better Auth) или
// гость (токен в httpOnly-cookie km_support). Только для маршрутов Next.js.

import type { NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { readSupportToken } from "./access";

export type SupportViewer =
  | { kind: "user"; userId: string; name: string; email: string; phone: string }
  | { kind: "guest"; token: string | null };

export async function resolveSupportViewer(request: NextRequest): Promise<SupportViewer> {
  const session = await auth.api.getSession({ headers: request.headers });
  if (session) {
    const user = await db.user.findUnique({
      where: { id: session.user.id },
      select: { id: true, name: true, email: true, phone: true },
    });
    if (user) {
      return {
        kind: "user",
        userId: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
      };
    }
  }
  return { kind: "guest", token: readSupportToken(request) };
}
