"use client";

// Hero-блок «Неделя кукол» + полоса преимуществ.
// Баннеры (постер, надзаголовок, заголовок, подпись, кнопка) и скорость их
// смены редактируются в админ-панели
// (/?admin=1 → «Функционал и баннеры») и приходят через content.
// В кадре всегда один баннер. Пустые надзаголовок/подпись просто скрываются.

import { FadeIn } from "./fade-in";
import { HeroBannerCarousel } from "./hero-carousel";
import { DEFAULT_HERO_BANNERS } from "./types";
import type { HeroBanner, HeroBannersSettings } from "./types";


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

    </section>
  );
}
