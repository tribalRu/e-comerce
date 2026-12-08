"use client";

// Настраиваемые блоки главной по шаблону (SiteSettings.homeTemplate).
// Фиксированные Меню/Логотипы/Баннер сюда не входят: они живут в шапке и Hero.
// Товарные блоки - горизонтальная карусель с ручным листанием (без автопрокрутки);
// пустой блок не рендерится, чтобы на главной не было пустых дыр.

import { useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { ProductCard } from "./product-card";
import { CategoryTiles } from "./category-tiles";
import { CollectionRibbon } from "./collection-ribbon";
import { SectionHeader } from "./section-header";
import type {
  CategoryWithCount,
  CollectionRibbonItem,
  HomeBlock,
  Product,
} from "./types";

interface HomeBlocksProps {
  template: HomeBlock[];
  categories: CategoryWithCount[];
  activeCategory: string;
  onSelectCategory: (slug: string) => void;
  ribbons: CollectionRibbonItem[];
  onOpenCollection: (slug: string) => void;
  onOpenProduct: (product: Product) => void;
  onAddProduct: (product: Product) => void;
  canAdd: boolean;
}

export function HomeBlocks({
  template,
  categories,
  activeCategory,
  onSelectCategory,
  ribbons,
  onOpenCollection,
  onOpenProduct,
  onAddProduct,
  canAdd,
}: HomeBlocksProps) {
  return (
    <>
      {template.map((block) => {
        if (block.type === "categories") {
          return (
            <CategoryTiles
              key={block.id}
              categories={categories}
              activeCategory={activeCategory}
              onSelectCategory={onSelectCategory}
            />
          );
        }

        if (block.type === "ribbon") {
          const ribbon = ribbons.find((item) => item.collectionSlug === block.collectionSlug);
          // Ленту удалили из «Коллекций» - блок просто не показывается
          if (!ribbon) return null;
          return (
            <section key={block.id} className="shop-container pt-6">
              <CollectionRibbon
                ribbon={ribbon}
                onOpenCollection={onOpenCollection}
                onOpenProduct={onOpenProduct}
                onAddProduct={onAddProduct}
                canAdd={canAdd}
              />
            </section>
          );
        }

        const config = PRODUCT_BLOCKS[block.type];
        return (
          <ProductBlock
            key={block.id}
            title={config.title}
            subtitle={config.subtitle}
            query={config.query}
            onOpenProduct={onOpenProduct}
            onAddProduct={onAddProduct}
            canAdd={canAdd}
          />
        );
      })}
    </>
  );
}

const PRODUCT_BLOCKS = {
  hits: {
    title: "Хиты продаж",
    subtitle: "Любимцы покупателей — проверены тысячами маленьких хозяек",
    query: "featured=1",
  },
  new: {
    title: "Новинки",
    subtitle: "Свежие поступления — первыми в каталоге",
    query: "new=1",
  },
  sale: {
    title: "Распродажа",
    subtitle: "Скидки на любимые куклы и наборы",
    query: "sale=1",
  },
  clearance: {
    title: "Ликвидация",
    subtitle: "Последние экземпляры — распродаём до нуля",
    query: "clearance=1",
  },
} as const;

/** Товарный блок: заголовок + ручная карусель карточек. */
function ProductBlock({
  title,
  subtitle,
  query,
  onOpenProduct,
  onAddProduct,
  canAdd,
}: {
  title: string;
  subtitle: string;
  query: string;
  onOpenProduct: (product: Product) => void;
  onAddProduct: (product: Product) => void;
  canAdd: boolean;
}) {
  const [products, setProducts] = useState<Product[] | null>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/products?${query}&limit=20`, { signal: controller.signal, cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: { products?: Product[] } | Product[]) => {
        const list = Array.isArray(data) ? data : (data.products ?? []);
        setProducts(list);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [query]);

  const scrollNext = () => {
    const element = scrollerRef.current;
    if (!element) return;
    element.scrollBy({ left: element.clientWidth * 0.8, behavior: "smooth" });
  };

  // Пустой или ещё не загруженный блок не показываем
  if (!products || products.length === 0) return null;

  return (
    <section className="shop-container pt-10" aria-label={title}>
      <SectionHeader title={title} subtitle={subtitle} />
      <div className="relative mt-5">
        <div
          ref={scrollerRef}
          className="thin-scrollbar flex snap-x gap-3 overflow-x-auto pb-1 sm:gap-4"
        >
          {products.map((product) => (
            <div key={product.id} className="w-[160px] shrink-0 snap-start sm:w-[180px]">
              <ProductCard
                product={product}
                onOpen={onOpenProduct}
                onAdd={onAddProduct}
                canAdd={canAdd}
              />
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={scrollNext}
          aria-label="Следующие товары"
          className="absolute -right-2 top-1/3 flex size-9 -translate-y-1/2 items-center justify-center rounded-full bg-white/95 text-gray-900 shadow-md ring-1 ring-gray-200 transition-colors hover:bg-white"
        >
          <ArrowRight className="size-4" aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
