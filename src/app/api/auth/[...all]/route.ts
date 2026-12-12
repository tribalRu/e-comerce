// Все маршруты Better Auth (/api/auth/*): вход, регистрация, выход, сессия.
import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/lib/auth";

export const { GET, POST } = toNextJsHandler(auth);
