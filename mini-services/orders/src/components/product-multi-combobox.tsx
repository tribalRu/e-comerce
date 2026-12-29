"use client";

// Мультивыбор товаров в админке orders (фильтр заказов и аналитика):
// выбранное - плашками в поле, варианты - список с чекбоксами и поиском.
// Пустой выбор означает «Все товары». Выбор сохраняется при смене запроса.

import { useEffect, useMemo, useRef, useState } from "react";
import type { Palette } from "@/lib/admin-theme";
import { matchesQuery, queryWords } from "@/lib/analytics-search";

interface ProductOption {
  productId: number;
  name: string;
}

// Высота панели: примерно 8 строк, дальше прокрутка
const LIST_MAX_HEIGHT = 340;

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

export function ProductMultiCombobox({
  products,
  value,
  onChange,
  p,
}: {
  products: ProductOption[];
  value: number[];
  onChange: (productIds: number[]) => void;
  p: Palette;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const selected = useMemo(
    () => products.filter((product) => value.includes(product.productId)),
    [products, value],
  );
  const found = useMemo(
    () => products.filter((product) => matchesQuery(product.name, query)),
    [products, query],
  );
  // Отмеченные - наверх списка, чтобы выбор был виден
  const visible = useMemo(() => {
    const checked = found.filter((product) => value.includes(product.productId));
    const rest = found.filter((product) => !value.includes(product.productId));
    return [...checked, ...rest];
  }, [found, value]);

  const allFoundSelected =
    found.length > 0 && found.every((product) => value.includes(product.productId));

  const toggleOne = (productId: number) => {
    onChange(
      value.includes(productId)
        ? value.filter((id) => id !== productId)
        : [...value, productId],
    );
  };

  // Отмечает или снимает все товары, подходящие под введённый текст
  const toggleAllFound = () => {
    const ids = found.map((product) => product.productId);
    if (allFoundSelected) onChange(value.filter((id) => !ids.includes(id)));
    else onChange([...value, ...ids.filter((id) => !value.includes(id))]);
  };

  const closeList = () => {
    setOpen(false);
    setQuery("");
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

  const chipStyle: React.CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    maxWidth: "100%",
    padding: "2px 4px 2px 8px",
    borderRadius: 6,
    background: "rgba(204, 0, 0, 0.14)",
    color: p.text,
    fontSize: 13,
  };
  const chipCross: React.CSSProperties = {
    border: "none",
    background: "none",
    color: p.muted,
    cursor: "pointer",
    fontSize: 15,
    lineHeight: 1,
    padding: "0 4px",
  };
  const linkButton: React.CSSProperties = {
    border: "none",
    background: "none",
    color: p.accent,
    cursor: "pointer",
    fontSize: 13,
    fontWeight: 600,
    padding: "4px 6px",
    textAlign: "left",
  };

  return (
    <div ref={rootRef} style={{ position: "relative", width: "min(480px, 100%)" }}>
      <div
        onClick={() => {
          setOpen(true);
          inputRef.current?.focus();
        }}
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 6,
          minHeight: 40,
          maxHeight: 132,
          overflowY: "auto",
          padding: "6px 12px",
          border: `1px solid ${p.inputBorder}`,
          borderRadius: 999,
          background: p.inputBg,
          cursor: "text",
          boxSizing: "border-box",
        }}
      >
        {selected.map((product) => (
          <span key={product.productId} style={chipStyle}>
            <span
              style={{
                maxWidth: 200,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {product.name}
            </span>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                toggleOne(product.productId);
              }}
              aria-label={`Убрать ${product.name}`}
              style={chipCross}
            >
              ×
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") closeList();
          }}
          placeholder={selected.length === 0 ? "Начните вводить название товара" : ""}
          aria-label="Фильтр по товарам"
          role="combobox"
          aria-expanded={open}
          style={{
            flex: 1,
            minWidth: 120,
            height: 28,
            border: "none",
            outline: "none",
            background: "none",
            color: p.inputText,
            fontSize: 14,
          }}
        />
      </div>

      {open ? (
        <div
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
            borderRadius: 12,
            boxShadow: "0 8px 24px rgba(0, 0, 0, 0.25)",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 8,
              padding: "2px 4px 6px",
              borderBottom: `1px solid ${p.border}`,
              marginBottom: 4,
            }}
          >
            <button
              type="button"
              onClick={toggleAllFound}
              disabled={found.length === 0}
              style={{
                ...linkButton,
                color: found.length === 0 ? p.muted : p.accent,
                cursor: found.length === 0 ? "default" : "pointer",
              }}
            >
              {allFoundSelected
                ? "Снять выбор со всех найденных"
                : `Выбрать все найденные (${found.length})`}
            </button>
            {value.length > 0 ? (
              <button type="button" onClick={() => onChange([])} style={linkButton}>
                Очистить
              </button>
            ) : null}
          </div>

          {visible.map((product) => {
            const checked = value.includes(product.productId);
            return (
              <label
                key={product.productId}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "6px 8px",
                  borderRadius: 6,
                  cursor: "pointer",
                  fontSize: 14,
                  color: p.text,
                  background: checked ? "rgba(204, 0, 0, 0.08)" : "none",
                }}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleOne(product.productId)}
                />
                <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>
                  <Highlighted name={product.name} query={query} color={p.accent} />
                </span>
              </label>
            );
          })}
          {visible.length === 0 ? (
            <div style={{ padding: "8px 10px", color: p.muted, fontSize: 14 }}>
              Ничего не найдено
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
