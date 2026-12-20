"use client";

// Комбобокс выбора товара в админке orders (фильтр заказов и аналитика):
// поле с вводом и выпадающий список. Пока пользователь печатает, фильтруется
// только список; данные обновляются после выбора варианта.
// Первый вариант всегда «Все товары».

import { useEffect, useMemo, useRef, useState } from "react";
import type { Palette } from "@/lib/admin-theme";
import { matchesQuery, queryWords } from "@/lib/analytics-search";

interface ProductOption {
  productId: number;
  name: string;
}

const ALL_LABEL = "Все товары";
// Высота панели: примерно 8 строк, дальше прокрутка
const LIST_MAX_HEIGHT = 320;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Подсветка совпадений запроса в названии варианта
function Highlighted({ name, query, color }: { name: string; query: string; color: string }) {
  const words = queryWords(query);
  if (words.length === 0) return <>{name}</>;
  const pattern = new RegExp(`(${words.map(escapeRegExp).join("|")})`, "gi");
  return (
    <>
      {name.split(pattern).map((part, index) =>
        index % 2 === 1 ? (
          <mark key={index} style={{ background: "none", color, fontWeight: 700 }}>
            {part}
          </mark>
        ) : (
          part
        ),
      )}
    </>
  );
}

export function ProductCombobox({
  products,
  value,
  onChange,
  p,
}: {
  products: ProductOption[];
  value: number | null;
  onChange: (productId: number | null) => void;
  p: Palette;
}) {
  const [open, setOpen] = useState(false);
  // Набранный текст; typed=false - поле показывает выбранное, список полный
  const [query, setQuery] = useState("");
  const [typed, setTyped] = useState(false);
  const [highlighted, setHighlighted] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const selected = products.find((product) => product.productId === value) ?? null;
  const display = selected ? selected.name : ALL_LABEL;

  const options = useMemo(() => {
    const filtered = typed ? products.filter((product) => matchesQuery(product.name, query)) : products;
    return [{ productId: null as number | null, name: ALL_LABEL }, ...filtered];
  }, [products, query, typed]);

  const closeList = () => {
    setOpen(false);
    setTyped(false);
    setQuery("");
    setHighlighted(0);
  };

  const openList = () => {
    setOpen(true);
    setTyped(false);
    setQuery("");
    setHighlighted(0);
    // Текст в поле выделяется: набор сразу заменяет его новым запросом
    window.requestAnimationFrame(() => inputRef.current?.select());
  };

  const choose = (option: { productId: number | null }) => {
    onChange(option.productId);
    closeList();
  };

  // Закрытие по клику вне поля
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) closeList();
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  // Подсвеченный вариант не должен уезжать за пределы прокрутки
  useEffect(() => {
    if (!open) return;
    const node = listRef.current?.children[highlighted] as HTMLElement | undefined;
    node?.scrollIntoView({ block: "nearest" });
  }, [highlighted, open]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) openList();
      else setHighlighted((index) => Math.min(index + 1, options.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlighted((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter") {
      if (!open) return;
      event.preventDefault();
      choose(options[highlighted]);
    } else if (event.key === "Escape") {
      closeList();
    } else if (event.key === "Tab") {
      closeList();
    }
  };

  const inputStyle: React.CSSProperties = {
    width: "100%",
    height: 42,
    padding: "0 34px 0 12px",
    border: `1px solid ${p.inputBorder}`,
    borderRadius: 8,
    fontSize: 15,
    background: p.inputBg,
    color: p.inputText,
    boxSizing: "border-box",
  };

  return (
    <div ref={rootRef} style={{ position: "relative", width: "min(420px, 100%)" }}>
      <input
        ref={inputRef}
        value={open && typed ? query : display}
        onChange={(event) => {
          setQuery(event.target.value);
          setTyped(true);
          setHighlighted(0);
        }}
        onClick={() => {
          if (!open) openList();
          // Повторный клик по открытому полю снова выделяет текст под замену
          else if (!typed) inputRef.current?.select();
        }}
        onKeyDown={onKeyDown}
        placeholder="Начните вводить название товара"
        aria-label="Выбор товара"
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        style={inputStyle}
      />
      {selected ? (
        <button
          type="button"
          onClick={() => {
            onChange(null);
            closeList();
          }}
          aria-label="Сбросить фильтр по товару"
          style={{
            position: "absolute",
            right: 6,
            top: "50%",
            transform: "translateY(-50%)",
            border: "none",
            background: "none",
            color: p.muted,
            cursor: "pointer",
            fontSize: 18,
            lineHeight: 1,
            padding: 4,
          }}
        >
          ×
        </button>
      ) : null}

      {open ? (
        <div
          ref={listRef}
          role="listbox"
          aria-label="Товары"
          style={{
            position: "absolute",
            top: "calc(100% + 4px)",
            left: 0,
            right: 0,
            zIndex: 20,
            maxHeight: LIST_MAX_HEIGHT,
            overflowY: "auto",
            padding: 4,
            background: p.card,
            border: `1px solid ${p.border}`,
            borderRadius: 10,
            boxShadow: "0 8px 24px rgba(0, 0, 0, 0.25)",
          }}
        >
          {options.map((option, index) => (
            <button
              key={option.productId ?? "all"}
              type="button"
              role="option"
              aria-selected={option.productId === value}
              onMouseEnter={() => setHighlighted(index)}
              onClick={() => choose(option)}
              style={{
                display: "block",
                width: "100%",
                textAlign: "left",
                padding: "8px 10px",
                border: "none",
                borderRadius: 6,
                cursor: "pointer",
                fontSize: 14,
                font: "inherit",
                color: p.text,
                background: index === highlighted ? "rgba(204, 0, 0, 0.12)" : "none",
              }}
            >
              {option.productId === null ? (
                ALL_LABEL
              ) : (
                <Highlighted
                  name={option.name}
                  query={typed ? query : ""}
                  color={p.accent}
                />
              )}
            </button>
          ))}
          {options.length === 1 ? (
            <div style={{ padding: "8px 10px", color: p.muted, fontSize: 14 }}>
              Ничего не найдено
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
