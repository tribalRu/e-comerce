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
import { APIError, createAuthMiddleware } from "better-auth/api";
import { weakPasswordReason } from "@/lib/password-strength";
import { resetPasswordEmail, sendEmail, verifyEmail } from "@/lib/email";
import { db } from "@/lib/db";

export const auth = betterAuth({
  database: prismaAdapter(db, { provider: "sqlite" }),
  session: {
    // 30 дней, активность продлевает сессию: вход не на каждое посещение
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
  },
  emailAndPassword: {
    enabled: true,
    // Аккаунт активен только после подтверждения почты (письмо - Resend).
    requireEmailVerification: true,
    minPasswordLength: 10,
    maxPasswordLength: 200,
    // Ссылка сброса живёт час и отправляется Resend
    resetPasswordTokenExpiresIn: 60 * 60,
    sendResetPassword: async ({ user, url }) => {
      const mail = resetPasswordEmail(user.name ?? "", url);
      await sendEmail({ to: user.email, ...mail });
    },
  },
  // Подтверждение email: письмо отправляется, но вход не блокируется
  // (requireEmailVerification не включаем - магазин не должен закрываться).
  emailVerification: {
    sendVerificationEmail: async ({ user, url }) => {
      const mail = verifyEmail(user.name ?? "", url);
      await sendEmail({ to: user.email, ...mail });
    },
  },
  // Дополнительные поля профиля (колонки модели user)
  user: {
    additionalFields: {
      phone: { type: "string", required: false, defaultValue: "" },
      birthday: { type: "string", required: false, defaultValue: "" },
    },
    // Смена email с подтверждением по ссылке из письма
    changeEmail: { enabled: true },
  },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      // Слабые пароли отсекаются и на сервере, а не только в форме.
      if (ctx.path !== "/sign-up/email") return;
      const password = (ctx.body as { password?: unknown } | undefined)?.password;
      if (typeof password !== "string") return;
      const reason = weakPasswordReason(password);
      if (reason) {
        throw new APIError("BAD_REQUEST", { message: reason });
      }
    }),
  },
  // Секрет и публичный адрес берутся из BETTER_AUTH_SECRET/BETTER_AUTH_URL;
  // Secure-cookie Better Auth выставляет сам, исходя из протокола baseURL.
});
