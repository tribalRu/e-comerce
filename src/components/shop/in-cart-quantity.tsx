"use client";

// Капсула «В корзине N шт.» с ± по краям и выпадающим списком количества:
// общий элемент для страницы товара и панели добавления в корзину.

import { useState } from "react";
import { ChevronDown, Minus, Plus } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { CartApi } from "./use-cart";

export function InCartQuantity({
  cart,
  itemId,
  quantity,
  max,
}: {
  cart: CartApi;
  /** id позиции в корзине */
  itemId: string;
  quantity: number;
  /** Верхняя граница: остаток товара или 99 для «под заказ» */
  max: number;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  // Варианты списка: 0–10 (как в референсе) и текущее значение
  const options = Array.from(
    new Set([0, ...Array.from({ length: Math.min(max, 10) }, (_, index) => index + 1), quantity]),
  ).sort((a, b) => a - b);

  return (
    <div className="flex h-11 items-center overflow-hidden rounded-full border border-emerald-600 text-emerald-700 sm:h-12">
      <button
        type="button"
        onClick={() =>
          quantity <= 1
            ? void cart.removeItem(itemId)
            : void cart.updateQty(itemId, quantity - 1)
        }
        disabled={cart.busy}
        aria-label="Уменьшить количество в корзине"
        className="flex h-full w-12 shrink-0 items-center justify-center transition-colors hover:bg-emerald-50 disabled:opacity-40"
      >
        <Minus className="size-4" aria-hidden="true" />
      </button>
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            disabled={cart.busy}
            aria-label={`В корзине ${quantity} шт., изменить количество`}
            className="flex h-full min-w-0 flex-1 items-center justify-center gap-1.5 text-sm font-bold transition-colors hover:bg-emerald-50 disabled:opacity-60"
          >
            В корзине {quantity} шт.
            <ChevronDown className="size-4" aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="center" className="thin-scrollbar max-h-72 w-24 overflow-y-auto">
          <DropdownMenuRadioGroup
            value={String(quantity)}
            onValueChange={(value) => {
              const next = Number(value);
              if (next === 0) void cart.removeItem(itemId);
              else void cart.updateQty(itemId, next);
            }}
          >
            {options.map((value) => (
              <DropdownMenuRadioItem key={value} value={String(value)} className="justify-center">
                {value}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <button
        type="button"
        onClick={() => void cart.updateQty(itemId, quantity + 1)}
        disabled={cart.busy || quantity >= max}
        aria-label="Увеличить количество в корзине"
        className="flex h-full w-12 shrink-0 items-center justify-center transition-colors hover:bg-emerald-50 disabled:opacity-40"
      >
        <Plus className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}
