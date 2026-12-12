// Better Auth: проверенная библиотека для флоу авторизации (сессии, CSRF,
// лимиты, сброс пароля, позже 2FA/OAuth/OIDC). Свой слой-обёртка вместо
// самописного ядра: безопасность поддерживается сообществом.
//
// Схему БД (user/session/account/verification) генерирует CLI Better Auth:
//   bunx @better-auth/cli generate
//
// Переменные окружения:
//   BETTER_AUTH_SECRET - подпись кук/токенов (≥32 символа);
//   BETTER_AUTH_URL    - публичный адрес сайта (http://192.168.1.74:3000 и т.п.).

import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { db } from "@/lib/db";

export const auth = betterAuth({
  database: prismaAdapter(db, { provider: "sqlite" }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 10,
    maxPasswordLength: 200,
  },
  // Секрет и публичный адрес берутся из BETTER_AUTH_SECRET/BETTER_AUTH_URL;
  // Secure-cookie Better Auth выставляет сам, исходя из протокола baseURL.
});
