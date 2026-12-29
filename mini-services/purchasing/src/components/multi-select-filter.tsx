"use client";

// Мультивыбор для фильтров в стиле «Управления заказами» / админки сайта:
// выбранные значения — чипами в pill-поле, варианты — списком с чекбоксами и поиском.

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface MultiSelectFilterItem<T extends string | number> {
  id: T;
  label: string;
}

export function MultiSelectFilter<T extends string | number>({
  items,
  value,
  onChange,
  placeholder,
  ariaLabel,
  className,
}: {
  items: MultiSelectFilterItem<T>[];
  value: T[];
  onChange: (ids: T[]) => void;
  placeholder: string;
  ariaLabel: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement | null>(null);
  const listId = useId();

  const selected = useMemo(
    () => items.filter((item) => value.includes(item.id)),
    [items, value],
  );
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? items.filter((item) => item.label.toLowerCase().includes(q)) : items;
  }, [items, query]);
  const allFoundSelected =
    found.length > 0 && found.every((item) => value.includes(item.id));

  const toggle = (id: T) => {
    onChange(value.includes(id) ? value.filter((item) => item !== id) : [...value, id]);
  };

  const toggleAllFound = () => {
    const ids = found.map((item) => item.id);
    if (allFoundSelected) onChange(value.filter((id) => !ids.includes(id)));
    else onChange([...value, ...ids.filter((id) => !value.includes(id))]);
  };

  const close = () => {
    setOpen(false);
    setQuery("");
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close();
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  return (
    <div ref={rootRef} className={cn("relative min-w-[220px] flex-1", className)}>
      <div
        onClick={() => setOpen(true)}
        className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-full border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-700 shadow-xs dark:border-white/15 dark:bg-[#18181b] dark:text-gray-200"
      >
        {selected.map((item) => (
          <span
            key={item.id}
            className="inline-flex max-w-full items-center gap-1 rounded-md bg-[#CC0000]/10 py-0.5 pl-2 pr-1 text-xs text-gray-900 dark:text-gray-100"
          >
            <span className="max-w-[160px] truncate">{item.label}</span>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                toggle(item.id);
              }}
              aria-label={`Убрать ${item.label}`}
              className="px-0.5 text-gray-500 hover:text-gray-900 dark:hover:text-gray-100"
            >
              <X className="size-3" aria-hidden="true" />
            </button>
          </span>
        ))}
        <input
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") close();
          }}
          placeholder={selected.length === 0 ? placeholder : ""}
          aria-label={ariaLabel}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          className="h-7 min-w-[120px] flex-1 border-none bg-transparent text-sm text-gray-900 outline-none placeholder:text-gray-400 dark:text-gray-100"
        />
      </div>

      {open ? (
        <div
          id={listId}
          className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 max-h-80 overflow-y-auto rounded-xl border border-gray-200 bg-white p-1 shadow-lg dark:border-white/10 dark:bg-[#18181b]"
        >
          <div className="flex items-center justify-between gap-2 border-b border-gray-100 px-1 pb-1.5 dark:border-white/10">
            <button
              type="button"
              onClick={toggleAllFound}
              disabled={found.length === 0}
              className="px-1 py-1 text-left text-xs font-semibold text-[#CC0000] disabled:text-gray-400 dark:text-red-400"
            >
              {allFoundSelected
                ? "Снять выбор со всех найденных"
                : `Выбрать все найденные (${found.length})`}
            </button>
            {value.length > 0 ? (
              <button
                type="button"
                onClick={() => onChange([])}
                className="px-1 py-1 text-xs font-semibold text-[#CC0000] dark:text-red-400"
              >
                Очистить
              </button>
            ) : null}
          </div>
          {found.length === 0 ? (
            <p className="px-2 py-2 text-sm text-gray-500 dark:text-gray-400">
              Ничего не найдено
            </p>
          ) : (
            found.map((item) => {
              const checked = value.includes(item.id);
              return (
                <label
                  key={item.id}
                  className={cn(
                    "flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-gray-900 dark:text-gray-100",
                    checked && "bg-[#CC0000]/5",
                  )}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggle(item.id)}
                    className="size-4 accent-[#CC0000]"
                  />
                  <span className="min-w-0 break-words">{item.label}</span>
                </label>
              );
            })
          )}
        </div>
      ) : null}
    </div>
  );
}
