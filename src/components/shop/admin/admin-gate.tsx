"use client";

// Вход в админку: показываем панель только после проверки серверной сессии.
// Пароль проверяется на сервере (ADMIN_PASSWORD), здесь он только передаётся
// в POST /api/admin/login; сама сессия — httpOnly-cookie, JS её не читает.

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, LockKeyhole } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AdminPanel } from "./admin-panel";

interface AdminGateProps {
  /** null — список (панель); "new" | id — открыт редактор товара */
  editTarget: "new" | number | null;
  onExit: () => void;
}

type AuthState = "loading" | "guest" | "admin" | "hidden";

export function AdminGate({ editTarget, onExit }: AdminGateProps) {
  const [state, setState] = useState<AuthState>("loading");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // onExit пересоздаётся родителем при каждом рендере — держим его в ref,
  // чтобы проверка сессии не перезапускалась.
  const exitRef = useRef(onExit);
  exitRef.current = onExit;

  useEffect(() => {
    let cancelled = false;
    fetch("/api/admin/session", { cache: "no-store" })
      .then(async (res) => {
        // 404 — на этом периметре админки не существует: форму входа не рисуем.
        if (res.status === 404) return { hidden: true, admin: false };
        const data = res.ok ? ((await res.json()) as { admin?: boolean }) : { admin: false };
        return { hidden: false, admin: Boolean(data.admin) };
      })
      .then((result) => {
        if (cancelled) return;
        if (result.hidden) {
          setState("hidden");
          exitRef.current();
          return;
        }
        setState(result.admin ? "admin" : "guest");
      })
      .catch(() => {
        if (!cancelled) setState("guest");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleLogin = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (submitting || password.length === 0) return;
      setSubmitting(true);
      setError(null);
      try {
        const res = await fetch("/api/admin/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password }),
        });
        if (res.ok) {
          setPassword("");
          setState("admin");
          return;
        }
        if (res.status === 429) {
          setError("Слишком много попыток входа. Попробуйте через минуту.");
        } else {
          setError("Неверный пароль");
        }
      } catch {
        setError("Не удалось войти. Попробуйте ещё раз.");
      } finally {
        setSubmitting(false);
      }
    },
    [password, submitting]
  );

  const handleLogout = useCallback(async () => {
    try {
      await fetch("/api/admin/logout", { method: "POST" });
    } catch {
      /* даже при сетевой ошибке возвращаем форму входа */
    }
    setPassword("");
    setError(null);
    setState("guest");
  }, []);

  if (state === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F7F7F7]">
        <p className="text-sm text-gray-500">Проверка доступа…</p>
      </div>
    );
  }

  if (state === "hidden") {
    return null;
  }

  if (state === "guest") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F7F7F7] px-4 py-10">
        <form
          onSubmit={handleLogin}
          className="w-full max-w-sm rounded-2xl border border-gray-200 bg-white p-6 shadow-sm"
        >
          <div className="flex size-11 items-center justify-center rounded-full bg-[#EBEBEB]">
            <LockKeyhole className="size-5 text-gray-700" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-xl font-extrabold tracking-tight text-gray-900">
            Вход в админку
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            Введите пароль администратора, чтобы управлять магазином.
          </p>

          <label
            htmlFor="admin-password"
            className="mt-5 block text-sm font-semibold text-gray-900"
          >
            Пароль
          </label>
          <Input
            id="admin-password"
            type="password"
            autoComplete="current-password"
            autoFocus
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="mt-1.5 rounded-full border-gray-300"
            aria-invalid={error !== null}
          />
          {error !== null && (
            <p role="alert" className="mt-2 text-sm text-[#CC0000]">
              {error}
            </p>
          )}

          <Button
            type="submit"
            disabled={submitting || password.length === 0}
            className="mt-4 w-full rounded-full bg-[#CC0000] text-white hover:bg-[#AA0000]"
          >
            {submitting ? "Входим…" : "Войти"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={onExit}
            className="mt-2 w-full rounded-full text-gray-600"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            На витрину
          </Button>
        </form>
      </div>
    );
  }

  return (
    <AdminPanel
      editTarget={editTarget}
      onExit={onExit}
      onLogout={handleLogout}
    />
  );
}
