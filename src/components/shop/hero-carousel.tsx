"use client";

// Слайдер главных баннеров. Один и тот же компонент используется на витрине и
// в превью редактора админки — поэтому превью показывает реальный вид блока
// (постеры и скорость смены).
//
// • в кадре всегда один баннер — на любом экране; смена листает по одному,
//   в конце возвращается к первому;
// • interval — скорость автоматической смены в секундах;
// • на витрине автопрокрутка замирает при наведении курсора;
// • в превью админки есть кнопка «пауза/продолжить»;
// • баннер — чистый постер: весь текст (надзаголовок, заголовок, подпись,
//   кнопка) вшивается непосредственно в картинку, HTML-текст поверх постера
//   не рендерится, поэтому настроек оформления в редакторе больше нет;
// • единственное оставшееся оформление — анимация (медленный зум / панорама
//   камеры; GIF/WEBP-постеры двигаются сами);
// • клик по постеру ведёт на цель, настроенную для конкретного баннера
//   (товар / категория / коллекция), либо к каталогу, если переходов нет —
//   цель приходит callback'ом onBannerClick; без него — onShopNow (превью админки).

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  type CarouselApi,
} from "@/components/ui/carousel";
import { cn } from "@/lib/utils";
import {
  DEFAULT_BANNER_STYLE,
  DEFAULT_HERO_BANNERS,
  DEFAULT_HERO_IMAGE,
  bannerLinkHref,
  normalizeBannerLink,
} from "./types";
import type { BannerStyle, HeroBanner } from "./types";

interface HeroBannerCarouselProps {
  banners: HeroBanner[];
  /** Скорость автоматической смены, секунд */
  interval: number;
  /** Фолбэк (и превью админки): клик по баннеру без цели ведёт к каталогу */
  onShopNow: () => void;
  /** Клик по баннеру: баннер + адрес его цели (null — к каталогу); без пропа — onShopNow */
  onBannerClick?: (banner: HeroBanner, href: string | null) => void;
  /** Режим превью в админке: кнопка паузы и отсутствие паузы при наведении */
  preview?: boolean;
  className?: string;
}

/** Оформление баннера с защитой от старых данных без этих полей */
function styleOf(banner: HeroBanner): BannerStyle {
  return {
    textVertical: banner.textVertical ?? DEFAULT_BANNER_STYLE.textVertical,
    textAlign: banner.textAlign ?? DEFAULT_BANNER_STYLE.textAlign,
    textScale: banner.textScale ?? DEFAULT_BANNER_STYLE.textScale,
    textTone: banner.textTone ?? DEFAULT_BANNER_STYLE.textTone,
    buttonPlacement: banner.buttonPlacement ?? DEFAULT_BANNER_STYLE.buttonPlacement,
    animate: banner.animate ?? DEFAULT_BANNER_STYLE.animate,
  };
}

/** Класс движения камеры на постере (GIF/WEBP-постеры двигаются сами) */
function posterAnimClass(style: BannerStyle): string | null {
  if (style.animate === "zoom") return "hero-anim-zoom";
  if (style.animate === "pan") return "hero-anim-pan";
  return null;
}

/** Текстовый блок: слева или справа (style.textAlign), иначе — слева.
 *  Только горизонталь: вертикаль всегда центр кадра (justify-center в базе). */
function textSideClass(style: BannerStyle): string {
  return style.textAlign === "right" ? "right-0 text-right" : "left-0 text-left";
}

/** Направление выезда текстового блока — с той же стороны, где он стоит */
function textInClass(style: BannerStyle): string {
  return style.textAlign === "right" ? "hero-text-in-right" : "hero-text-in-left";
}

/** Подпись кнопки-постера для скринридеров: цель перехода конкретного баннера */
function bannerClickLabel(banner: HeroBanner, index: number, total: number): string {
  const type = normalizeBannerLink(banner.link).type;
  const action =
    type === "product"
      ? "открыть товар"
      : type === "category"
        ? "открыть категорию"
        : type === "collection"
          ? "открыть подборку"
          : "перейти к каталогу";
  return `Промо-баннер ${index + 1} из ${total}: ${action}`;
}

export function HeroBannerCarousel({
  banners,
  interval,
  onShopNow,
  onBannerClick,
  preview = false,
  className,
}: HeroBannerCarouselProps) {
  const items = banners.length > 0 ? banners : DEFAULT_HERO_BANNERS.items;
  const canRotate = items.length > 1;

  const [api, setApi] = useState<CarouselApi | null>(null);
  const [current, setCurrent] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [hovered, setHovered] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    if (!api) return;
    const sync = () => setCurrent(api.selectedScrollSnap());
    sync();
    api.on("select", sync);
    api.on("reInit", sync);
    return () => {
      api.off("select", sync);
      api.off("reInit", sync);
    };
  }, [api]);

  // Уважаем системную настройку «уменьшить движение»
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduceMotion(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  const scrollPrev = useCallback(() => {
    if (!api) return;
    if (api.canScrollPrev()) {
      api.scrollPrev();
    } else {
      api.scrollTo(items.length - 1, true);
    }
  }, [api, items.length]);

  const scrollNext = useCallback(() => {
    if (!api) return;
    if (api.canScrollNext()) {
      api.scrollNext();
    } else {
      api.scrollTo(0, true);
    }
  }, [api]);

  // Авто-масштаб: кадр подстраивается под натуральную пропорцию постера
  // активного слайда (высота = ширина ÷ пропорция) — постер виден целиком
  // без обрезки, что в превью, что на витрине.
  const [imageRatios, setImageRatios] = useState<Record<string, number>>({});
  const activeBanner = items[current] ?? items[0];
  const activeRatio = activeBanner ? imageRatios[activeBanner.id] : undefined;
  const fallbackRatio = Object.values(imageRatios)[0];
  const frameRatio = Math.min(4, Math.max(1.2, activeRatio ?? fallbackRatio ?? 2));

  const handlePosterLoad = (banner: HeroBanner) => (event: React.SyntheticEvent<HTMLImageElement>) => {
    const image = event.currentTarget;
    if (image.naturalWidth > 0 && image.naturalHeight > 0) {
      const ratio = image.naturalWidth / image.naturalHeight;
      setImageRatios((prev) =>
        prev[banner.id] === ratio ? prev : { ...prev, [banner.id]: ratio },
      );
    }
  };

  // Автоматическая смена. В превью не останавливается при наведении — так
  // скорость и анимация видны сразу; на витрине пауза при наведении.
  useEffect(() => {
    if (!api || !canRotate || !playing || reduceMotion) return;
    if (!preview && hovered) return;
    const delay = Math.max(1, interval) * 1000;
    const timer = window.setInterval(scrollNext, delay);
    return () => window.clearInterval(timer);
  }, [api, canRotate, hovered, interval, playing, preview, reduceMotion, scrollNext]);

  return (
    <div className={cn("relative", className)}>
      <Carousel
        key={items.length}
        setApi={setApi}
        opts={{ align: "start", containScroll: "trimSnaps" }}
        className={cn(preview && "select-none")}
        aria-label="Баннеры магазина"
        onMouseEnter={preview ? undefined : () => setHovered(true)}
        onMouseLeave={preview ? undefined : () => setHovered(false)}
        onFocus={preview ? undefined : () => setHovered(true)}
        onBlur={preview ? undefined : () => setHovered(false)}
      >
        <CarouselContent className="-ml-3 sm:-ml-4">
          {items.map((banner, index) => {
            const style = styleOf(banner);

            return (
              <CarouselItem
                key={banner.id || index}
                className="pl-3 sm:pl-4"
                aria-label={`Баннер ${index + 1} из ${items.length}`}
              >
                <div
                  className="relative isolate overflow-hidden rounded-xl bg-gray-100 [container-type:inline-size] sm:rounded-2xl"
                  style={{ aspectRatio: String(frameRatio) }}
                >
                  {/* Баннер — постер кликабелен целиком и ведёт на цель
                      перехода баннера, а без цели — к каталогу (onShopNow);
                      текстовый блок не перехватывает клик — ведёт туда же */}
                  <button
                    type="button"
                    onClick={() =>
                      onBannerClick
                        ? onBannerClick(banner, bannerLinkHref(banner.link))
                        : onShopNow()
                    }
                    aria-label={bannerClickLabel(banner, index, items.length)}
                    className="group absolute inset-0 h-full w-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#CC0000]"
                  >
                    <Image
                      src={banner.image?.trim() || DEFAULT_HERO_IMAGE}
                      alt={`Промо-баннер ${index + 1}`}
                      fill
                      priority={index === 0}
                      unoptimized
                      onLoad={handlePosterLoad(banner)}
                      sizes="(max-width: 768px) 100vw, 1200px"
                      className={cn("object-cover", posterAnimClass(style))}
                    />

                    {/* Текстовый блок: появляется слайдом со своей стороны после
                        того, как баннер встал на место; ключ пересоздаёт блок при
                        смене активного слайда — анимация проигрывается заново */}
                    {(banner.title.trim() || banner.subtitle.trim() || banner.ctaText.trim()) && (
                      <span
                        key={`text-${banner.id}-${current === index}`}
                        className={cn(
                          "pointer-events-none absolute inset-y-0 flex w-[46%] max-w-[560px] flex-col justify-center gap-[1.2cqw] px-[4cqw]",
                          textSideClass(style),
                          !reduceMotion && `hero-text-appear ${textInClass(style)}`,
                        )}
                      >
                        {banner.title.trim() && (
                          <span className="block whitespace-pre-line text-[4.4cqw] font-bold uppercase leading-[1.04] tracking-tight text-white [text-shadow:0_2px_12px_rgba(0,0,0,0.45)] [transform:scaleY(1.15)]">
                            {banner.title}
                          </span>
                        )}
                        {banner.subtitle.trim() && (
                          <span className="block text-[1.7cqw] font-medium leading-snug text-white/95 [text-shadow:0_1px_8px_rgba(0,0,0,0.45)]">
                            {banner.subtitle}
                          </span>
                        )}
                        {banner.ctaText.trim() && (
                          <span className="mt-[1.4cqw] inline-flex w-fit items-center justify-center rounded-full bg-[#CC0000] px-[2.8cqw] py-[1.2cqw] text-[1.4cqw] font-bold text-white shadow-md transition-colors group-hover:bg-[#A80000]">
                            {banner.ctaText}
                          </span>
                        )}
                      </span>
                    )}
                  </button>
                </div>
              </CarouselItem>
            );
          })}
        </CarouselContent>

        {canRotate && (
          <>
            <button
              type="button"
              onClick={scrollPrev}
              aria-label="Предыдущий баннер"
              className="absolute left-2 top-1/2 z-10 flex size-9 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-gray-900 shadow-md transition-colors hover:bg-white sm:left-3"
            >
              <ChevronLeft className="size-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={scrollNext}
              aria-label="Следующий баннер"
              className="absolute right-2 top-1/2 z-10 flex size-9 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-gray-900 shadow-md transition-colors hover:bg-white sm:right-3"
            >
              <ChevronRight className="size-5" aria-hidden="true" />
            </button>
          </>
        )}

        {preview && canRotate && (
          <button
            type="button"
            onClick={() => setPlaying((value) => !value)}
            aria-label={playing ? "Остановить смену баннеров" : "Запустить смену баннеров"}
            className="absolute right-2 top-2 z-20 flex items-center gap-1 rounded-full bg-black/55 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-white backdrop-blur-sm transition-colors hover:bg-black/70"
          >
            {playing ? (
              <Pause className="size-3" aria-hidden="true" />
            ) : (
              <Play className="size-3" aria-hidden="true" />
            )}
            {playing ? "Пауза" : "Пуск"}
          </button>
        )}
      </Carousel>

      {canRotate && (
        <div className="mt-3 flex items-center justify-center gap-1.5">
          {items.map((banner, index) => (
            <button
              key={banner.id || index}
              type="button"
              onClick={() => api?.scrollTo(index)}
              aria-label={`Показать баннер ${index + 1}`}
              aria-current={current === index ? "true" : undefined}
              className={cn(
                "h-2 rounded-full transition-all",
                current === index
                  ? "w-5 bg-[#CC0000]"
                  : "w-2 bg-gray-300 hover:bg-gray-400",
              )}
            />
          ))}
        </div>
      )}
    </div>
  );
}
