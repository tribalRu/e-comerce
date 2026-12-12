"use client";

// Форма нового пароля по ссылке из письма (?reset=1&token=...).
// Токен одноразовый и живёт час (Better Auth); после смены все сессии
// пользователя отзываются библиотекой.

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { weakPasswordReason } from "@/lib/password-strength";

export function ResetPasswordCard({
  token,
  onDone,
}: {
  token: string;
  onDone: () => void;
}) {
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    const reason = weakPasswordReason(password);
    if (reason) {
      setError(reason);
      return;
    }
    if (password !== repeat) {
      setError("Пароли не совпадают");
      return;
    }

    setBusy(true);
    try {
      const result = await authClient.resetPassword({ newPassword: password, token });
      if (result.error) {
        setError(result.error.message ?? "Ссылка недействительна или устарела");
        return;
      }
      setDone(true);
    } catch {
      setError("Сервер недоступен — попробуйте ещё раз");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="shop-container pb-10 pt-6 sm:pt-8">
      <div className="mx-auto max-w-md rounded-xl border border-gray-200 bg-white p-5 sm:p-6">
        <h1 className="text-xl font-extrabold text-gray-900">Новый пароль</h1>

        {done ? (
          <>
            <p className="mt-2 text-sm text-gray-600">
              Пароль обновлён, все прежние сеансы завершены. Войдите с новым паролем.
            </p>
            <Button
              type="button"
              onClick={onDone}
              className="mt-4 w-full rounded-full bg-[#CC0000] text-white hover:bg-[#A80000]"
            >
              Перейти в аккаунт
            </Button>
          </>
        ) : (
          <form onSubmit={(event) => void submit(event)} className="mt-3 space-y-3">
            <div>
              <Label htmlFor="reset-password">Новый пароль</Label>
              <Input
                id="reset-password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Не меньше 10 символов"
                className="mt-1.5"
                required
              />
            </div>
            <div>
              <Label htmlFor="reset-repeat">Повторите пароль</Label>
              <Input
                id="reset-repeat"
                type="password"
                autoComplete="new-password"
                value={repeat}
                onChange={(event) => setRepeat(event.target.value)}
                className="mt-1.5"
                required
              />
            </div>
            {error ? (
              <p role="alert" className="rounded-lg bg-[#FCE8E8] px-3 py-2 text-sm text-[#A80000]">
                {error}
              </p>
            ) : null}
            <Button
              type="submit"
              disabled={busy}
              className="h-11 w-full rounded-full bg-[#CC0000] text-sm font-bold text-white hover:bg-[#A80000]"
            >
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              Сохранить пароль
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}
