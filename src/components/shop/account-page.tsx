"use client";

// Личный кабинет покупателя (?account=1).
//
// Этап 1: сессия Better Auth, профиль, списки (избранное/«купить позже» ещё
// локальные - перенос в аккаунт синхронизацией), выход. Заказы и адреса -
// заглушки-секции, их API появится следующим этапом.

import { useMemo, useState } from "react";
import { Heart, LogOut, PackageSearch, ShoppingBag, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { useProductLists } from "./product-lists";
import { AuthDialog } from "./auth-dialog";

export function AccountPage({ onContinue }: { onContinue: () => void }) {
  const { data: session, isPending } = authClient.useSession();
  const lists = useProductLists();
  const [authOpen, setAuthOpen] = useState(false);

  const favoritesCount = lists.favoriteIds.size;
  const laterCount = lists.laterIds.size;

  const signOut = async () => {
    await authClient.signOut();
    onContinue();
  };

  const createdAt = useMemo(() => {
    const value = session?.user?.createdAt;
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString("ru-RU");
  }, [session?.user?.createdAt]);

  if (isPending) {
    return (
      <div className="shop-container pb-10 pt-6 sm:pt-8">
        <p className="text-sm text-gray-500">Загружаем аккаунт…</p>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="shop-container pb-10 pt-6 sm:pt-8">
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-gray-300 py-16 text-center">
          <UserRound className="size-12 text-gray-300" aria-hidden="true" />
          <p className="text-lg font-bold text-gray-900">Войдите в аккаунт</p>
          <p className="max-w-sm text-sm text-gray-500">
            В аккаунте сохраняются заказы, избранное и списки покупок.
          </p>
          <Button
            type="button"
            onClick={() => setAuthOpen(true)}
            className="mt-1 rounded-full bg-[#CC0000] text-white hover:bg-[#A80000]"
          >
            Войти или зарегистрироваться
          </Button>
        </div>
        <AuthDialog open={authOpen} onOpenChange={setAuthOpen} />
      </div>
    );
  }

  const card = "rounded-xl border border-gray-200 bg-white p-5";

  return (
    <div className="shop-container pb-10 pt-6 sm:pt-8">
      <h1 className="text-2xl font-extrabold tracking-tight text-gray-900 sm:text-3xl">
        Здравствуйте, {session.user.name || "покупатель"}
      </h1>
      <p className="mt-1 text-sm text-gray-500">
        {session.user.email}
        {createdAt ? ` · аккаунт с ${createdAt}` : ""}
      </p>

      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {/* Профиль */}
        <section className={card} aria-label="Профиль">
          <h2 className="flex items-center gap-2 text-sm font-bold text-gray-900">
            <UserRound className="size-4 text-[#CC0000]" aria-hidden="true" />
            Профиль
          </h2>
          <p className="mt-2 text-sm text-gray-600">{session.user.name || "Имя не задано"}</p>
          <p className="text-sm text-gray-600">{session.user.email}</p>
        </section>

        {/* Заказы */}
        <section className={card} aria-label="Заказы">
          <h2 className="flex items-center gap-2 text-sm font-bold text-gray-900">
            <ShoppingBag className="size-4 text-[#CC0000]" aria-hidden="true" />
            Заказы
          </h2>
          <p className="mt-2 text-sm text-gray-500">
            История заказов появится здесь — сейчас заказы уходят по телефону и email.
          </p>
        </section>

        {/* Списки */}
        <section className={card} aria-label="Мои списки">
          <h2 className="flex items-center gap-2 text-sm font-bold text-gray-900">
            <Heart className="size-4 text-[#CC0000]" aria-hidden="true" />
            Мои списки
          </h2>
          <p className="mt-2 flex items-center justify-between text-sm text-gray-600">
            Избранное <span className="font-bold text-gray-900">{favoritesCount}</span>
          </p>
          <p className="flex items-center justify-between text-sm text-gray-600">
            Купить позже <span className="font-bold text-gray-900">{laterCount}</span>
          </p>
          <p className="mt-2 text-xs text-gray-400">
            Списки пока хранятся в этом браузере и перенесутся в аккаунт автоматически.
          </p>
        </section>

        {/* Адреса */}
        <section className={card} aria-label="Адреса доставки">
          <h2 className="flex items-center gap-2 text-sm font-bold text-gray-900">
            <PackageSearch className="size-4 text-[#CC0000]" aria-hidden="true" />
            Адреса доставки
          </h2>
          <p className="mt-2 text-sm text-gray-500">Сохранённых адресов пока нет.</p>
        </section>
      </div>

      <Button
        type="button"
        variant="outline"
        onClick={() => void signOut()}
        className="mt-6 rounded-full border-gray-300"
      >
        <LogOut className="size-4" aria-hidden="true" />
        Выйти
      </Button>
    </div>
  );
}
