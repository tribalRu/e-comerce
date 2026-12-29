"use client";

// Выпадающий выбор позиции каталога сайта с живым поиском.
// Пока пользователь печатает, productId очищен; выбор из списка
// заполняет productId, название и коды площадок.

import { useEffect, useMemo, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { Check, X } from "lucide-react";
import type { CatalogProduct } from "@/lib/catalog-types";
import { cn } from "@/lib/utils";

function matchesProduct(product: CatalogProduct, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return (
    product.name.toLowerCase().includes(needle) ||
    product.sourceName.toLowerCase().includes(needle) ||
    product.sourceCodes.toLowerCase().includes(needle) ||
    String(product.id) === needle
  );
}

export function ProductSearchSelect({
  id,
  products,
  productId,
  name,
  onType,
  onPick,
  onClear,
  required = false,
  className,
}: {
  id: string;
  products: CatalogProduct[];
  productId: string;
  name: string;
  onType: (name: string) => void;
  onPick: (product: CatalogProduct) => void;
  onClear: () => void;
  required?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [typing, setTyping] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement | null>(null);

  const selectedId = productId ? Number(productId) : null;
  const filtered = useMemo(() => {
    if (!typing) return products;
    return products.filter((product) => matchesProduct(product, query));
  }, [products, typing, query]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
        setTyping(false);
        setQuery("");
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  const choose = (product: CatalogProduct) => {
    onPick(product);
    setOpen(false);
    setTyping(false);
    setQuery("");
  };

  return (
    <div ref={rootRef} className="relative">
      <Input
        id={id}
        value={typing ? query : name}
        onChange={(event) => {
          const value = event.target.value;
          setQuery(value);
          setTyping(true);
          setOpen(true);
          onType(value);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            setOpen(false);
            setTyping(false);
            setQuery("");
          }
        }}
        placeholder="Начните вводить название товара"
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-listbox`}
        required={required}
        className={cn(className, productId ? "pr-9" : undefined)}
      />
      {productId ? (
        <button
          type="button"
          aria-label="Очистить товар"
          onClick={() => {
            onClear();
            setOpen(false);
            setTyping(false);
            setQuery("");
          }}
          className="absolute right-2 top-1/2 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-full text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-white/10 dark:hover:text-gray-200"
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      ) : null}

      {open ? (
        <div
          id={`${id}-listbox`}
          role="listbox"
          className="absolute left-0 right-0 top-[calc(100%+4px)] z-40 max-h-72 overflow-y-auto rounded-xl border border-gray-200 bg-white p-1 shadow-lg dark:border-white/10 dark:bg-[#18181b]"
        >
          {filtered.length === 0 ? (
            <p className="px-2 py-2 text-sm text-gray-500 dark:text-gray-400">
              {products.length === 0 ? "Позиции сайта не загружены" : "Ничего не найдено"}
            </p>
          ) : (
            filtered.map((product) => {
              const selected = selectedId === product.id;
              return (
                <button
                  key={product.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => choose(product)}
                  className={cn(
                    "flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm text-gray-900 hover:bg-gray-100 dark:text-gray-100 dark:hover:bg-white/10",
                    selected && "bg-[#CC0000]/5",
                  )}
                >
                  <span className="mt-0.5 size-4 shrink-0">
                    {selected ? <Check className="size-4 text-[#CC0000]" aria-hidden="true" /> : null}
                  </span>
                  <span className="min-w-0">
                    <span className="block break-words font-medium">{product.name}</span>
                    {product.sourceName && product.sourceName !== product.name ? (
                      <span className="mt-0.5 block break-words text-xs text-gray-500 dark:text-gray-400">
                        {product.sourceName}
                      </span>
                    ) : null}
                  </span>
                </button>
              );
            })
          )}
        </div>
      ) : null}
    </div>
  );
}
