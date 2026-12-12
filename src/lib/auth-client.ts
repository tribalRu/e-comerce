"use client";

// Клиент Better Auth для React-компонентов (вход, регистрация, сессия).
// Серверная часть - src/lib/auth.ts, маршруты - /api/auth/[...all].

import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient();
