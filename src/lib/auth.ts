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
import { changeEmailEmail, passwordChangedEmail, resetPasswordEmail, sendEmail, verifyEmail } from "@/lib/email";
import { db } from "@/lib/db";
import { isCompletePhone } from "@/lib/phone";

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
      // Сервисное письмо: отвечать на него не нужно
      await sendEmail({ to: user.email, ...mail, replyTo: null });
    },
  },
  // Подтверждение email: письмо отправляется, но вход не блокируется
  // (requireEmailVerification не включаем - магазин не должен закрываться).
  emailVerification: {
    sendVerificationEmail: async ({ user, url }) => {
      const mail = verifyEmail(user.name ?? "", url);
      await sendEmail({ to: user.email, ...mail, replyTo: null });
    },
    // Письмо подтверждения уходит сразу после регистрации
    sendOnSignUp: true,
  },
  // Дополнительные поля профиля (колонки модели user)
  user: {
    additionalFields: {
      phone: { type: "string", required: false, defaultValue: "" },
      birthday: { type: "string", required: false, defaultValue: "" },
    },
    // Смена email с подтверждением по ссылке из письма
    changeEmail: {
      enabled: true,
      // Подтверждение уходит на текущий адрес: угнанная сессия не сменит email молча
      sendChangeEmailConfirmation: async ({ user, newEmail, url }) => {
        const mail = changeEmailEmail(user.name ?? "", newEmail, url);
        await sendEmail({ to: user.email, ...mail, replyTo: null });
      },
    },
  },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      // Профиль: телефон и день рождения проверяем и на сервере
      if (ctx.path === "/update-user") {
        const data = (ctx.body as { phone?: unknown; birthday?: unknown } | undefined) ?? {};
        if (typeof data.phone === "string") {
          if (data.phone.length > 20) {
            throw new APIError("BAD_REQUEST", { message: "Слишком длинный номер телефона" });
          }
          if (data.phone && !isCompletePhone(data.phone)) {
            throw new APIError("BAD_REQUEST", { message: "Укажите корректный номер телефона (10 цифр)" });
          }
        }
        if (typeof data.birthday === "string" && data.birthday) {
          if (
            !/^\d{4}-\d{2}-\d{2}$/.test(data.birthday) ||
            Number.isNaN(Date.parse(data.birthday))
          ) {
            throw new APIError("BAD_REQUEST", { message: "Укажите корректную дату рождения" });
          }
          if (data.birthday > new Date().toISOString().slice(0, 10)) {
            throw new APIError("BAD_REQUEST", {
              message: "Дата рождения не может быть в будущем",
            });
          }
        }
        return;
      }
      // Слабые пароли отсекаются и на сервере, а не только в форме:
      // при регистрации - password, при смене и сбросе - newPassword.
      const body = ctx.body as { password?: unknown; newPassword?: unknown } | undefined;
      const password =
        ctx.path === "/sign-up/email"
          ? body?.password
          : ctx.path === "/change-password" || ctx.path === "/reset-password"
            ? body?.newPassword
            : undefined;
      if (typeof password !== "string") return;
      const reason = weakPasswordReason(password);
      if (reason) {
        throw new APIError("BAD_REQUEST", { message: reason });
      }
    }),
    // После успешной смены пароля - уведомление на почту аккаунта
    after: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== "/change-password") return;
      if (ctx.context.returned instanceof APIError) return;
      const session = ctx.context.session;
      if (!session) return;
      const mail = passwordChangedEmail(session.user.name ?? "");
      void sendEmail({ to: session.user.email, ...mail, replyTo: null });
    }),
  },
  // Секрет и публичный адрес берутся из BETTER_AUTH_SECRET/BETTER_AUTH_URL;
  // Secure-cookie Better Auth выставляет сам, исходя из протокола baseURL.
});
