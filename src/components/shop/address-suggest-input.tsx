"use client";

// Поле формы адреса с подсказками Яндекс Геосаджеста: варианты под инпутом,
// выбор заполняет поле. Эндпоинт без ключа YANDEX_SUGGEST_API_KEY отдаёт
// пустой список - поле работает как обычный ввод. Выбор подсказки отдаётся
// наружу через onPick: родитель добирает область и индекс геокодером.

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export function AddressSuggestInput({
  id,
  value,
  onChange,
  onPick,
  onBlur,
  placeholder,
  required,
  maxLength,
  autoComplete,
  className,
  kind = "street",
  clearLabel = "Очистить поле",
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  onPick: (suggestion: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  required?: boolean;
  maxLength?: number;
  autoComplete?: string;
  className?: string;
  kind?: "city" | "street";
  clearLabel?: string;
}) {
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Порядковый номер запроса: ответ устаревшего игнорируется
  const requestId = useRef(0);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const loadSuggestions = (query: string) => {
    if (timer.current) clearTimeout(timer.current);
    if (query.trim().length < 3) {
      requestId.current += 1;
      setSuggestions([]);
      setOpen(false);
      return;
    }
    timer.current = setTimeout(async () => {
      const id = ++requestId.current;
      try {
        const response = await fetch(
          `/api/account/address-suggest?query=${encodeURIComponent(query.trim())}&kind=${kind}`,
        );
        const data = (await response.json().catch(() => null)) as
          | { suggestions?: string[] }
          | null;
        if (id !== requestId.current) return; // ответ устарел
        const list = Array.isArray(data?.suggestions) ? data.suggestions : [];
        setSuggestions(list);
        setActive(-1);
        setOpen(list.length > 0);
      } catch {
        // Подсказки необязательны: сбой сети не ломает поле
      }
    }, 300);
  };

  const clear = () => {
    requestId.current += 1;
    if (timer.current) clearTimeout(timer.current);
    onChange("");
    setOpen(false);
    setSuggestions([]);
    setActive(-1);
  };

  const pick = (suggestion: string) => {
    // Инвалидируем летящие запросы: поздний ответ не перевзведёт список
    requestId.current += 1;
    if (timer.current) clearTimeout(timer.current);
    onChange(suggestion);
    onPick(suggestion);
    setOpen(false);
    setSuggestions([]);
    setActive(-1);
  };

  return (
    <div className="relative">
      <Input
        id={id}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
          loadSuggestions(event.target.value);
        }}
        onKeyDown={(event) => {
          if (!open || suggestions.length === 0) return;
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setActive((index) => (index + 1) % suggestions.length);
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setActive((index) => (index <= 0 ? suggestions.length - 1 : index - 1));
          } else if (event.key === "Enter" && active >= 0) {
            event.preventDefault(); // Enter в форме отправляет её - не даём
            pick(suggestions[active]);
          } else if (event.key === "Escape") {
            setOpen(false);
          }
        }}
        onBlur={() => {
          setOpen(false);
          onBlur?.();
        }}
        placeholder={placeholder}
        required={required}
        maxLength={maxLength}
        autoComplete={autoComplete}
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-suggest-list`}
        aria-autocomplete="list"
        className={cn(className, value ? "pr-9" : undefined)}
      />
      {value ? (
        <button
          type="button"
          onMouseDown={(event) => event.preventDefault()}
          onClick={clear}
          aria-label={clearLabel}
          title="Очистить поле"
          className="absolute right-2 top-1/2 z-10 flex size-7 -translate-y-1/2 items-center justify-center rounded-full text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/30"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      ) : null}
      {open ? (
        <ul
          id={`${id}-suggest-list`}
          role="listbox"
          className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-xl border border-gray-200 bg-white py-1 shadow-lg"
          onMouseDown={(event) => event.preventDefault()} // клик не уводит фокус с поля
        >
          {suggestions.map((suggestion, index) => (
            <li key={suggestion}>
              <button
                type="button"
                role="option"
                aria-selected={index === active}
                onMouseEnter={() => setActive(index)}
                onClick={() => pick(suggestion)}
                className={`block w-full truncate px-3 py-2 text-left text-sm text-gray-800 ${
                  index === active ? "bg-gray-100" : "bg-white"
                }`}
              >
                {suggestion}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
