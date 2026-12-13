"use client";

// Клиент Better Auth для React-компонентов (вход, регистрация, сессия).
// Серверная часть - src/lib/auth.ts, маршруты - /api/auth/[...all].

import { createAuthClient } from "better-auth/react";
import { inferAdditionalFields } from "better-auth/client/plugins";
import type { auth } from "@/lib/auth";

// Дополнительные поля профиля (phone и т.п.) типизируются из конфига сервера
export const authClient = createAuthClient({
  plugins: [inferAdditionalFields<typeof auth>()],
});
