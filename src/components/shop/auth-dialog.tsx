"use client";

// Вход и регистрация покупателя: одна модалка, две вкладки.
// Авторизация - Better Auth (auth-client); после успеха родитель обновляет
// сессию и, если нужно, уводит в личный кабинет.

import { useState } from "react";
import { Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { syncListsToAccount } from "./product-lists";
import { generatePassword, weakPasswordReason } from "@/lib/password-strength";
import { cn } from "@/lib/utils";

export function AuthDialog({
  open,
  onOpenChange,
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
}) {
  const [mode, setMode] = useState<"login" | "register" | "reset">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (mode === "reset") {
      setBusy(true);
      try {
        const result = await authClient.requestPasswordReset({
          email: email.trim(),
          redirectTo: `${window.location.origin}/?reset=1`,
        });
        if (result.error) {
          setError(result.error.message ?? "Не удалось отправить письмо");
          return;
        }
        setNotice("Письмо со ссылкой отправлено — проверьте почту");
      } catch {
        setError("Сервер недоступен — попробуйте ещё раз");
      } finally {
        setBusy(false);
      }
      return;
    }
    if (mode === "register") {
      // Сервер проверяет то же правило (Better Auth hook), здесь - быстрая подсказка
      const reason = weakPasswordReason(password);
      if (reason) {
        setError(reason);
        return;
      }
    }
    setBusy(true);
    try {
      const result =
        mode === "login"
          ? await authClient.signIn.email({ email: email.trim(), password })
          : await authClient.signUp.email({ email: email.trim(), password, name: name.trim() });

      if (result.error) {
        setError(
          mode === "login"
            ? result.error.code === "EMAIL_NOT_VERIFIED" || /verif/i.test(result.error.message ?? "")
              ? "Подтвердите email по ссылке из письма"
              : "Неверный email или пароль"
            : (result.error.message ?? "Не удалось создать аккаунт"),
        );
        return;
      }

      setPassword("");
      if (mode === "register") {
        // Письмо-подтверждение уже отправлено: аккаунт активируется по ссылке.
        setNotice("Аккаунт создан. Проверьте почту и подтвердите его по ссылке из письма.");
        setMode("login");
        return;
      }
      // Локальные избранное/«купить позже» переносим в аккаунт (фоном)
      void syncListsToAccount();
      onOpenChange(false);
      onSuccess?.();
    } catch {
      setError("Сервер недоступен — попробуйте ещё раз");
    } finally {
      setBusy(false);
    }
  };

  const tabClass = (active: boolean) =>
    cn(
      "flex-1 rounded-full px-4 py-2 text-sm font-semibold transition-colors",
      active ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-800",
    );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-xl font-extrabold text-gray-900">
            {mode === "login" ? "Вход в аккаунт" : "Регистрация"}
          </DialogTitle>
          <DialogDescription className="text-sm text-gray-500">
            {mode === "login"
              ? "Войдите, чтобы видеть заказы, избранное и списки покупок"
              : "Создайте аккаунт — заказы и списки сохранятся в нём"}
          </DialogDescription>
        </DialogHeader>

        {mode !== "reset" ? (
        <div className="flex gap-1 rounded-full bg-gray-100 p-1">
          <button type="button" className={tabClass(mode === "login")} onClick={() => setMode("login")}>
            Вход
          </button>
          <button
            type="button"
            className={tabClass(mode === "register")}
            onClick={() => setMode("register")}
          >
            Регистрация
          </button>
        </div>
        ) : (
          <button
            type="button"
            onClick={() => setMode("login")}
            className="text-xs font-semibold text-[#CC0000] hover:underline"
          >
            ← Назад ко входу
          </button>
        )}

        <form onSubmit={submit} className="space-y-3">
          {mode === "register" ? (
            <div>
              <Label htmlFor="auth-name">Имя</Label>
              <Input
                id="auth-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Как к вам обращаться"
                maxLength={80}
                className="mt-1.5"
                required
              />
            </div>
          ) : null}
          <div>
            <Label htmlFor="auth-email">Email</Label>
            <Input
              id="auth-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="maria@example.ru"
              className="mt-1.5"
              required
            />
          </div>
          {mode !== "reset" ? (
          <div>
            <Label htmlFor="auth-password">Пароль</Label>
            <div className="relative mt-1.5">
              <Input
                id="auth-password"
                type={showPassword ? "text" : "password"}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={mode === "register" ? "Не меньше 10 символов" : "••••••••••"}
                minLength={mode === "register" ? 10 : undefined}
                className="pr-16"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((value) => !value)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-gray-500 hover:text-gray-800"
                aria-label={showPassword ? "Скрыть пароль" : "Показать пароль"}
              >
                {showPassword ? "скрыть" : "показать"}
              </button>
            </div>
            {mode === "register" ? (
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                <button
                  type="button"
                  onClick={() => {
                    setPassword(generatePassword());
                    setShowPassword(true);
                    setError(null);
                  }}
                  className="text-xs font-semibold text-[#CC0000] hover:underline"
                >
                  Сгенерировать надёжный пароль
                </button>
                <span className="text-xs text-gray-400">буквы + цифры, от 10 символов</span>
              </div>
            ) : null}
          </div>
          ) : null}
          {mode === "login" ? (
            <button
              type="button"
              onClick={() => {
                setMode("reset");
                setError(null);
                setNotice(null);
              }}
              className="self-start text-xs font-semibold text-[#CC0000] hover:underline"
            >
              Забыли пароль?
            </button>
          ) : null}

          {error ? (
            <p role="alert" className="rounded-lg bg-[#FCE8E8] px-3 py-2 text-sm text-[#A80000]">
              {error}
            </p>
          ) : null}
          {notice ? (
            <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
              {notice}
            </p>
          ) : null}

          <Button
            type="submit"
            disabled={busy}
            className="h-11 w-full rounded-full bg-[#CC0000] text-sm font-bold text-white hover:bg-[#A80000]"
          >
            {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
            {mode === "login" ? "Войти" : mode === "reset" ? "Отправить ссылку" : "Зарегистрироваться"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
