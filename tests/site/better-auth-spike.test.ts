// Спайк Better Auth: регистрация, вход и отказ по неверному паролю
// работают через библиотеку (без самописного ядра).

import { describe, expect, it } from "vitest";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";

describe("Better Auth", () => {
  it("регистрирует, входит и отклоняет неверный пароль", async () => {
    const email = `spike-${Date.now()}@example.com`;
    const password = "Spike-Doll-2026";

    const signUp = await auth.api.signUpEmail({
      body: { email, password, name: "Спайк" },
    });
    expect(signUp.user.email).toBe(email);
    // requireEmailVerification: в тестах подтверждаем почту напрямую в БД
    await db.user.update({ where: { email }, data: { emailVerified: true } });

    const signIn = await auth.api.signInEmail({ body: { email, password } });
    expect(signIn.token).toBeTruthy();

    await expect(
      auth.api.signInEmail({ body: { email, password: "wrong-password-1" } }),
    ).rejects.toThrow();

    await db.user.deleteMany({ where: { email } });
  });
  it("слабый пароль отклоняется и на сервере", async () => {
    await expect(
      auth.api.signUpEmail({
        body: {
          email: `weak-${Date.now()}@example.com`,
          password: "123456789admin",
          name: "Слабый",
        },
      }),
    ).rejects.toThrow();
  });

});
