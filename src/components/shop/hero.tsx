"use client";

// Hero-блок «Неделя кукол» + полоса преимуществ.
// Баннеры (постер, надзаголовок, заголовок, подпись, кнопка) и скорость их
// смены редактируются в админ-панели
// (/?admin=1 → «Функционал и баннеры») и приходят через content.
// В кадре всегда один баннер. Пустые надзаголовок/подпись просто скрываются.

import { RotateCcw, ShieldCheck, Truck } from "lucide-react";
import { FadeIn } from "./fade-in";
import { HeroBannerCarousel } from "./hero-carousel";
import { DEFAULT_HERO_BANNERS } from "./types";
import type { HeroBanner, HeroBannersSettings } from "./types";

const USP = [
  { icon: Truck, title: "Быстрая доставка", text: "Бесплатно при заказе от 3 000 ₽" },
  { icon: RotateCcw, title: "Лёгкий возврат", text: "90 дней на раздумья" },
  { icon: ShieldCheck, title: "Гарантия качества", text: "Сертифицированные куклы" },
];

export function Hero({
  onShopNow,
  content,
  onBannerClick,
}: {
  onShopNow: () => void;
  content?: HeroBannersSettings;
  /** Клик по баннеру ведёт на его настроенную цель (страница товара/категории/коллекции) */
  onBannerClick?: (banner: HeroBanner, href: string | null) => void;
}) {
  const banners =
    content && content.items.length > 0 ? content.items : DEFAULT_HERO_BANNERS.items;
  const interval = content?.interval ?? DEFAULT_HERO_BANNERS.interval;

  return (
    <section className="shop-container pt-4 sm:pt-6" aria-label="Главный баннер">
      <FadeIn>
        <HeroBannerCarousel
          banners={banners}
          interval={interval}
          onShopNow={onShopNow}
          onBannerClick={onBannerClick}
        />
      </FadeIn>

      <div className="mt-4 grid gap-3 sm:grid-cols-3 sm:gap-4">
        {USP.map((usp, index) => (
          <FadeIn key={usp.title} delay={0.08 * (index + 1)}>
            <div className="flex items-center gap-3.5 rounded-xl border border-gray-200 bg-white p-4">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[#FCE8E8] text-[#CC0000]">
                <usp.icon className="size-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-bold text-gray-900">{usp.title}</p>
                <p className="mt-0.5 truncate text-xs text-gray-500 sm:text-[13px]">{usp.text}</p>
              </div>
            </div>
          </FadeIn>
        ))}
      </div>
    </section>
  );
}
