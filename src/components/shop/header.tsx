"use client";

// Шапка в стиле Target (референс — скриншот 2025-редизайна):
// тонкая красная полоса сверху → белый бар: логотип, ссылки
// «Категории ▾ / Каталог / Акции», серая пилюля поиска с
// микрофоном и лупой, кнопка ИИ «Спроси у Zeta», аккаунт, корзина.
// ИИ-функции, самовывоз и аккаунт — заглушки «В разработке»; голосовой поиск
// пишет короткую фразу и распознаёт её через /api/voice/transcribe.

import {
  Check,
  ChevronDown,
  CircleUserRound,
  Loader2,
  LogOut,
  Mic,
  Search,
  ShoppingCart,
  Sparkles,
  Square,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { AuthDialog } from "./auth-dialog";
import { authClient } from "@/lib/auth-client";
import { useVoiceSearch, type VoiceSearchError } from "@/hooks/use-voice-search";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { brandBarHref } from "./types";
import { ShopLogo } from "./logo";
import type { BrandBarItem, CategoryWithCount, SiteFeatures } from "./types";

interface HeaderProps {
  /** Переключатели функционала из /api/settings (админ-панель) */
  features: SiteFeatures;
  categories: CategoryWithCount[];
  activeCategory: string;
  onSelectCategory: (slug: string) => void;
  /** Бренды полосы под меню (пустой список — полосы нет) */
  brands: BrandBarItem[];
  onSelectBrand: (item: BrandBarItem) => void;
  cartCount: number;
  onOpenCart: () => void;
  searchInput: string;
  onSearchInputChange: (value: string) => void;
  onSubmitSearch: (query: string, source?: "manual" | "voice") => void;
  /** Ссылка для запуска голосовой записи извне (кнопка «Повторить» в пустом каталоге) */
  voiceRetryRef?: { current: (() => void) | null };
  onGoDeals: () => void;
  /** Переход на страницу каталога (?catalog=1) */
  onGoCatalog: () => void;
  onGoHome: () => void;
  /** Переход в личный кабинет (?account=1) */
  onGoAccount: () => void;
}

// Тексты ошибок голосового поиска (коды из useVoiceSearch)
const VOICE_ERROR_MESSAGES: Record<VoiceSearchError, { title: string; description: string }> = {
  "mic-denied": {
    title: "Микрофон недоступен",
    description: "Разрешите доступ к микрофону в настройках браузера",
  },
  empty: {
    title: "Не удалось расслышать",
    description: "Попробуйте сказать ещё раз",
  },
  "rate-limited": {
    title: "Слишком много запросов",
    description: "Подождите минуту и попробуйте снова",
  },
  unavailable: {
    title: "Голосовой поиск временно недоступен",
    description: "Попробуйте чуть позже",
  },
  network: {
    title: "Не получилось распознать",
    description: "Проверьте соединение и попробуйте ещё раз",
  },
  insecure: {
    title: "Голосовой поиск работает по HTTPS",
    description: "Откройте сайт по защищённому адресу (https://…) — браузер не даёт микрофон на HTTP-странице",
  },
  unsupported: {
    title: "Браузер не поддерживает голосовой ввод",
    description: "Откройте сайт в Chrome, Edge, Safari или Firefox",
  },
};

export function Header({
  features,
  categories,
  activeCategory,
  onSelectCategory,
  brands,
  onSelectBrand,
  cartCount,
  onOpenCart,
  searchInput,
  onSearchInputChange,
  onSubmitSearch,
  voiceRetryRef,
  onGoDeals,
  onGoCatalog,
  onGoHome,
  onGoAccount,
}: HeaderProps) {
  // Сессия покупателя (Better Auth): гость видит модалку входа
  const { data: session } = authClient.useSession();
  const [authOpen, setAuthOpen] = useState(false);
  // Меню аккаунта (боковая панель) для вошедшего покупателя
  const [accountOpen, setAccountOpen] = useState(false);
  const { toast } = useToast();
  const totalProducts = categories.reduce((sum, item) => sum + item.count, 0);
  // Скрытые бренды остаются в настройках, но на полосе не показываются
  const visibleBrands = brands.filter((brand) => !brand.hidden);
  const hasStrip = visibleBrands.length > 0;

  // Заглушка для функций в разработке (ИИ, самовывоз, аккаунт)
  const comingSoon = (feature: string) => {
    toast({
      title: "В разработке",
      description: `${feature} появится совсем скоро — оставайтесь с нами!`,
    });
  };

  // Голосовой поиск: запись фразы → распознавание → сразу поиск по тексту
  const voice = useVoiceSearch({
    onResult: (text) => {
      onSearchInputChange(text);
      onSubmitSearch(text, "voice");
    },
    onError: (code) => {
      const message = VOICE_ERROR_MESSAGES[code];
      toast({ title: message.title, description: message.description });
    },
  });

  // Кнопка «Повторить голосом» в пустом каталоге запускает запись через эту ссылку
  useEffect(() => {
    if (!voiceRetryRef) return;
    voiceRetryRef.current = voice.start;
    return () => {
      voiceRetryRef.current = null;
    };
  }, [voiceRetryRef, voice.start]);

  // Выход из аккаунта: закрываем меню и возвращаемся на витрину
  const signOut = async () => {
    await authClient.signOut();
    setAccountOpen(false);
    window.location.assign("/");
  };

  // Строка меню аккаунта: слева раздел, справа серое действие (как в референсе)
  const accountRowClass =
    "flex w-full items-center justify-between gap-3 border-b border-gray-100 px-5 py-3.5 text-left transition-colors last:border-b-0 hover:bg-gray-50";

  const navLinkClass =
    "whitespace-nowrap text-[15px] font-semibold text-[#333] transition-colors hover:text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/30 focus-visible:ring-offset-2 rounded-sm";

  return (
    <header className="sticky top-0 z-50 bg-white shadow-[0_2px_10px_rgba(0,0,0,0.08)] print:hidden">
      {/* Тонкая красная полоса, как на референсе */}
      <div className="h-3 bg-[#CC0000]" aria-hidden="true" />

      {/* Основной белый бар — компактный, лого заходит нижней частью на полосу брендов */}
      <div className="shop-container flex items-center gap-3 py-1 sm:gap-5">
        {/* Логотип-яблочко (только знак, как у Target): со страницы товара — на витрину */}
        <button
          type="button"
          onClick={onGoHome}
          className={cn(
            "relative z-10 flex shrink-0 items-start overflow-visible rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/30",
            // с полосой: компактный бар, лого нижней частью заходит на полосу
            hasStrip ? "h-[60px]" : "h-[92px] sm:h-[108px]",
          )}
          aria-label="Zetashop — на главную"
        >
          <ShopLogo className="h-[92px] w-auto sm:h-[108px]" />
        </button>

        {/* Навигация: Категории (дропдаун) · Каталог · Акции */}
        <nav aria-label="Основная навигация" className="hidden items-center gap-5 md:flex">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className={cn(navLinkClass, "flex items-center gap-1")}>
                Категории
                <ChevronDown className="size-4" aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64 rounded-xl p-1.5">
              <DropdownMenuItem
                onSelect={() => onSelectCategory("all")}
                className="gap-2 rounded-lg py-2.5 text-[15px] font-medium text-[#333]"
              >
                <span className="flex-1">Все товары</span>
                {activeCategory === "all" ? (
                  <Check className="size-4 text-[#CC0000]" aria-hidden="true" />
                ) : (
                  <span className="text-xs tabular-nums text-gray-400">{totalProducts}</span>
                )}
              </DropdownMenuItem>
              <DropdownMenuSeparator className="my-1" />
              {categories.map((category) => (
                <DropdownMenuItem
                  key={category.slug}
                  onSelect={() => onSelectCategory(category.slug)}
                  className="gap-2 rounded-lg py-2.5 text-[15px] font-medium text-[#333]"
                >
                  <span className="flex-1">{category.name}</span>
                  {activeCategory === category.slug ? (
                    <Check className="size-4 text-[#CC0000]" aria-hidden="true" />
                  ) : (
                    <span className="text-xs tabular-nums text-gray-400">{category.count}</span>
                  )}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <button type="button" onClick={onGoCatalog} className={navLinkClass}>
            Каталог
          </button>

          <button type="button" onClick={onGoDeals} className={navLinkClass}>
            Акции
          </button>
        </nav>

        {/* Пилюля поиска + кнопка ИИ */}
        <form
          role="search"
          className="flex min-w-0 flex-1 items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            onSubmitSearch(searchInput);
          }}
        >
          <div className="relative min-w-0 flex-1">
            <label htmlFor="shop-search" className="sr-only">
              Поиск по каталогу
            </label>
            <Input
              id="shop-search"
              type="search"
              value={searchInput}
              onChange={(e) => onSearchInputChange(e.target.value)}
              placeholder="Что найти для вашей куклы?"
              className="h-10 rounded-full border-transparent bg-[#F7F7F7] pl-5 pr-[76px] text-[15px] placeholder:text-gray-500 focus-visible:border-[#CC0000] focus-visible:ring-[#CC0000]/25 sm:h-11"
            />
            {/* Пока идёт запись — видно, что слушаем и что «стоп» жать не нужно */}
            {voice.state === "recording" && (
              <span className="pointer-events-none absolute left-3 top-1/2 flex -translate-y-1/2 items-center gap-2 rounded-full bg-white px-3 py-1 text-[13px] font-semibold text-[#CC0000] shadow-sm sm:left-4">
                <span className="size-2 animate-pulse rounded-full bg-[#CC0000]" aria-hidden="true" />
                Говорите…
              </span>
            )}
            <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center">
              {/* Кнопка видна всегда, когда опция включена в админке: если браузер
                  не даёт микрофон (HTTP вместо HTTPS и т.п.), клик объяснит причину тостом */}
              {features.voiceSearch && (
                <button
                  type="button"
                  onClick={voice.toggle}
                  disabled={voice.state === "processing"}
                  title={
                    voice.state === "recording"
                      ? "Остановить запись"
                      : voice.state === "processing"
                        ? "Распознаю речь"
                        : "Голосовой поиск — скажите фразу, запись остановится сама"
                  }
                  aria-label={
                    voice.state === "recording"
                      ? "Остановить голосовой ввод"
                      : voice.state === "processing"
                        ? "Распознаю речь"
                        : "Голосовой поиск"
                  }
                  aria-pressed={voice.state === "recording"}
                  className={cn(
                    "flex size-8 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/30",
                    voice.state === "recording"
                      ? "bg-[#CC0000] text-white hover:bg-[#B00000]"
                      : "text-gray-600 hover:bg-[#EBEBEB] hover:text-gray-900",
                    voice.state === "processing" && "cursor-wait opacity-70",
                  )}
                >
                  {voice.state === "processing" ? (
                    <Loader2 className="size-[18px] animate-spin" aria-hidden="true" />
                  ) : voice.state === "recording" ? (
                    <Square className="size-[14px] fill-current" aria-hidden="true" />
                  ) : (
                    <Mic className="size-[18px]" aria-hidden="true" />
                  )}
                </button>
              )}
              <span className="sr-only" role="status" aria-live="polite">
                {voice.state === "recording"
                  ? "Слушаю…"
                  : voice.state === "processing"
                    ? "Распознаю…"
                    : ""}
              </span>
              <button
                type="submit"
                aria-label="Искать"
                className="flex size-8 items-center justify-center rounded-full text-gray-600 transition-colors hover:bg-[#EBEBEB] hover:text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/30"
              >
                <Search className="size-[18px]" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* ИИ-кнопка «Спроси у Zeta» (заглушка «В разработке»);
              скрывается, когда ИИ-помощник выключен в админ-панели */}
          {features.aiAssistant && (
            <button
              type="button"
              onClick={() => comingSoon("ИИ-помощник Zeta")}
              className="hidden h-10 shrink-0 items-center gap-2 rounded-full border border-[#CC0000] bg-white px-3 text-[13px] font-bold transition-colors hover:bg-[#FDF4F4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/30 focus-visible:ring-offset-2 sm:flex sm:h-11 sm:px-3.5"
              aria-label="Спроси у Zeta — ИИ-помощник"
            >
              <Sparkles className="size-4 shrink-0 text-[#CC0000]" aria-hidden="true" />
              <span className="hidden text-gray-900 sm:inline">Спроси&nbsp;у&nbsp;</span>
              <span className="hidden text-[#CC0000] sm:inline">Zeta</span>
              <span className="sr-only">— ИИ-помощник</span>
            </button>
          )}
        </form>

        {/* Аккаунт — скрывается, когда личный кабинет выключен в админ-панели */}
        {features.account && (
          <button
            type="button"
            onClick={() => (session ? setAccountOpen(true) : setAuthOpen(true))}
            className="hidden items-center gap-1.5 rounded-full px-1.5 py-1.5 text-[13px] font-semibold text-[#333] transition-colors hover:text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/30 lg:flex"
            aria-label={session ? "Аккаунт - меню" : "Аккаунт - войти или зарегистрироваться"}
          >
            <CircleUserRound className="size-6" aria-hidden="true" />
            <span>
              {session ? `Привет, ${session.user.name || "покупатель"}` : "Привет, гость"}
            </span>
          </button>
        )}

        {/* Корзина — скрывается, когда корзина выключена в админ-панели */}
        {features.cart && (
          <button
            type="button"
            onClick={onOpenCart}
            className="relative flex size-10 shrink-0 items-center justify-center rounded-full text-[#333] transition-colors hover:bg-[#F7F7F7] hover:text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/30"
            aria-label={`Корзина, товаров: ${cartCount}`}
          >
            <ShoppingCart className="size-6" aria-hidden="true" />
            {cartCount > 0 && (
              <span className="absolute right-0.5 top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#CC0000] px-1 text-[10px] font-bold tabular-nums text-white ring-2 ring-white">
                {cartCount > 99 ? "99+" : cartCount}
              </span>
            )}
          </button>
        )}
      </div>

      {/* Полоса брендов: белые силуэты логотипов на красном; клик — фильтр по линейке.
          Нижняя часть логотипа сайта заходит на полосу (лого выше коробки кнопки). */}
      {hasStrip && (
        <div className="relative bg-[#CC0000]">
          <nav
            aria-label="Бренды"
            className="shop-container flex items-center gap-8 overflow-x-auto py-2 pl-4 [scrollbar-width:none] md:justify-around md:pl-56 [&::-webkit-scrollbar]:hidden"
          >
            {visibleBrands.map((brand) => (
              <a
                key={brand.id}
                href={brandBarHref(brand) ?? "#"}
                onClick={(event) => {
                  event.preventDefault();
                  onSelectBrand(brand);
                }}
                className="flex shrink-0 items-center justify-center rounded-sm px-1 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                aria-label={`Бренд ${brand.name}`}
              >
                {brand.logo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={brand.logo}
                    alt=""
                    draggable={false}
                    className="h-7 w-auto max-w-28 object-contain [filter:brightness(0)_invert(1)]"
                  />
                ) : (
                  <span className="text-sm font-bold tracking-wide text-white">{brand.name}</span>
                )}
              </a>
            ))}
          </nav>
        </div>
      )}
      {/* Меню аккаунта: боковая панель со ссылками по разделам кабинета */}
      <Sheet open={accountOpen} onOpenChange={setAccountOpen}>
        <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-0 sm:max-w-sm">
          <SheetHeader className="px-5 py-4">
            <SheetTitle className="text-left text-xl font-bold text-gray-900">
              Привет, {session?.user.name || "покупатель"}
            </SheetTitle>
          </SheetHeader>
          <nav aria-label="Меню аккаунта" className="border-t border-gray-200">
            <button
              type="button"
              onClick={() => {
                setAccountOpen(false);
                onGoAccount();
              }}
              className={accountRowClass}
            >
              <span className="font-semibold text-gray-900">Мой аккаунт</span>
              <span className="text-sm text-gray-500">Управление аккаунтом</span>
            </button>
            <a href="/?account=orders" className={accountRowClass}>
              <span className="font-semibold text-gray-900">История покупок</span>
              <span className="text-sm text-gray-500">Заказы и статусы</span>
            </a>
            <a href="/?account=addresses" className={accountRowClass}>
              <span className="font-semibold text-gray-900">Адреса</span>
              <span className="text-sm text-gray-500">Доставка и самовывоз</span>
            </a>
            <a href="/?account=reviews" className={accountRowClass}>
              <span className="font-semibold text-gray-900">Отзывы</span>
              <span className="text-sm text-gray-500">Оценить покупки</span>
            </a>
            <a href="/?catalog=1" className={accountRowClass}>
              <span className="font-semibold text-gray-900">Продолжить покупки</span>
              <span className="text-sm text-gray-500">Смотреть товары</span>
            </a>
            <a href="/?favorites=1" className={accountRowClass}>
              <span className="font-semibold text-gray-900">Списки и избранное</span>
              <span className="text-sm text-gray-500">Создать + управлять</span>
            </a>
            <a href="mailto:mail@zetashop.top" className={accountRowClass}>
              <span className="font-semibold text-gray-900">Обратная связь</span>
              <span className="text-sm text-gray-500">Напишите нам</span>
            </a>
          </nav>
          <div className="mt-2 border-t border-gray-200">
            <button
              type="button"
              onClick={() => void signOut()}
              className="flex w-full items-center gap-3 px-5 py-3.5 text-left font-semibold text-gray-900 transition-colors hover:bg-gray-50"
            >
              <LogOut className="size-5 shrink-0 text-[#CC0000]" aria-hidden="true" />
              Выйти
            </button>
          </div>
        </SheetContent>
      </Sheet>
      <AuthDialog open={authOpen} onOpenChange={setAuthOpen} />
    </header>
  );
}
