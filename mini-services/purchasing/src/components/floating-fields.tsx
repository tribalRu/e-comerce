"use client";

// Единые поля форм сервиса закупок: подпись плавает на рамке поля,
// страна — с живыми подсказками по ISO-коду, русскому и английскому названию.

import { useMemo, useState, type ReactNode } from "react";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { searchCountries, type CountryOption } from "@/lib/countries";
import { searchCurrencies, CURRENCIES, type CurrencyOption } from "@/lib/currencies";
import { cn } from "@/lib/utils";
import { ChevronDown } from "lucide-react";

export function FloatingInput({
  id,
  label,
  value,
  onChange,
  required = false,
  placeholder = " ",
  readOnly = false,
  autoFocus = false,
  type = "text",
  inputMode,
  maxLength,
  className,
}: {
  id: string;
  label: string;
  value: string;
  onChange?: (value: string) => void;
  required?: boolean;
  placeholder?: string;
  readOnly?: boolean;
  autoFocus?: boolean;
  type?: React.HTMLInputTypeAttribute;
  inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"];
  maxLength?: number;
  className?: string;
}) {
  const alwaysFloat = type === "date" || type === "month" || type === "time";
  return (
    <div className="group relative">
      <Input
        id={id}
        type={type}
        inputMode={inputMode}
        maxLength={maxLength}
        value={value}
        onChange={(event) => onChange?.(event.target.value)}
        placeholder={placeholder}
        required={required}
        readOnly={readOnly}
        autoFocus={autoFocus}
        className={cn(
          "h-11 rounded-xl border-gray-400 bg-transparent px-3 text-base placeholder:text-transparent focus-visible:border-[#CC0000] focus-visible:ring-[#CC0000]/20 md:text-base dark:bg-input/30",
          readOnly && "bg-[#F7F7F7] text-gray-700 dark:bg-input/30",
          className,
        )}
      />
      <label
        htmlFor={id}
        className={cn(
          "pointer-events-none absolute left-3 -translate-y-1/2 px-1 text-gray-500 transition-all duration-150",
          alwaysFloat
            ? "top-0 bg-card text-xs text-gray-600"
            : "top-1/2 text-base group-focus-within:top-0 group-focus-within:bg-card group-focus-within:text-xs group-focus-within:text-gray-600 group-has-[input:not(:placeholder-shown)]:top-0 group-has-[input:not(:placeholder-shown)]:bg-card group-has-[input:not(:placeholder-shown)]:text-xs group-has-[input:not(:placeholder-shown)]:text-gray-600",
        )}
      >
        {label}
        {required ? " *" : ""}
      </label>
    </div>
  );
}

export function FloatingCountryInput({
  id,
  label,
  value,
  onChange,
  required = false,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const suggestions = useMemo<CountryOption[]>(
    () => (focused ? searchCountries(value) : []),
    [focused, value],
  );
  const showList = focused && suggestions.length > 0;
  const safeActiveIndex = Math.min(activeIndex, Math.max(0, suggestions.length - 1));

  const selectCountry = (country: CountryOption) => {
    onChange(country.code);
    setFocused(false);
    setActiveIndex(0);
  };

  return (
    <div className="relative">
      <div className="group relative">
        <Input
          id={id}
          value={value}
          onChange={(event) => {
            onChange(event.target.value);
            setFocused(true);
            setActiveIndex(0);
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setFocused(true);
              setActiveIndex((index) =>
                Math.min(Math.max(0, suggestions.length - 1), index + 1),
              );
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setActiveIndex((index) => Math.max(0, index - 1));
            } else if (event.key === "Enter" && showList) {
              event.preventDefault();
              const country = suggestions[safeActiveIndex];
              if (country) selectCountry(country);
            } else if (event.key === "Escape") {
              setFocused(false);
            } else if (event.key === "Tab") {
              setFocused(false);
            }
          }}
          placeholder=" "
          required={required}
          autoComplete="off"
          role="combobox"
          aria-expanded={showList}
          aria-autocomplete="list"
          className="h-11 rounded-xl border-gray-400 bg-transparent px-3 pr-9 text-base placeholder:text-transparent focus-visible:border-[#CC0000] focus-visible:ring-[#CC0000]/20 md:text-base dark:bg-input/30"
        />
        <label
          htmlFor={id}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 px-1 text-base text-gray-500 transition-all duration-150 group-focus-within:top-0 group-focus-within:bg-card group-focus-within:text-xs group-focus-within:text-gray-600 group-has-[input:not(:placeholder-shown)]:top-0 group-has-[input:not(:placeholder-shown)]:bg-card group-has-[input:not(:placeholder-shown)]:text-xs group-has-[input:not(:placeholder-shown)]:text-gray-600"
        >
          {label}
          {required ? " *" : ""}
        </label>
        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-gray-500" />
      </div>
      {showList ? (
        <ul
          role="listbox"
          aria-label="Подсказки стран"
          className="absolute inset-x-0 top-full z-40 mt-1 max-h-64 overflow-y-auto rounded-xl border border-gray-200 bg-white py-1 shadow-lg dark:border-white/10 dark:bg-[#18181b]"
        >
          {suggestions.map((country, index) => (
            <li key={country.code}>
              <button
                type="button"
                role="option"
                aria-selected={index === safeActiveIndex}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => selectCountry(country)}
                className={cn(
                  "flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-gray-800 hover:bg-gray-100 dark:text-gray-100 dark:hover:bg-white/10",
                  index === safeActiveIndex && "bg-gray-50 dark:bg-white/10",
                )}
              >
                <span className="w-7 shrink-0 font-mono text-xs font-semibold text-[#CC0000]">
                  {country.code}
                </span>
                <span className="truncate">{country.name}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function FloatingCurrencyInput({
  id,
  label,
  value,
  onChange,
  required = false,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const normalizedCode = value.trim().toUpperCase();
  const suggestionQuery = CURRENCIES.some((currency) => currency.code === normalizedCode)
    ? ""
    : value;
  const suggestions = useMemo<CurrencyOption[]>(
    () => (focused ? searchCurrencies(suggestionQuery) : []),
    [focused, suggestionQuery],
  );
  const showList = focused && suggestions.length > 0;
  const safeActiveIndex = Math.min(activeIndex, Math.max(0, suggestions.length - 1));

  const selectCurrency = (currency: CurrencyOption) => {
    onChange(currency.code);
    setFocused(false);
    setActiveIndex(0);
  };

  return (
    <div className="relative">
      <div className="group relative">
        <Input
          id={id}
          value={value}
          onChange={(event) => {
            onChange(event.target.value);
            setFocused(true);
            setActiveIndex(0);
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setFocused(true);
              setActiveIndex((index) =>
                Math.min(Math.max(0, suggestions.length - 1), index + 1),
              );
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setActiveIndex((index) => Math.max(0, index - 1));
            } else if (event.key === "Enter" && showList) {
              event.preventDefault();
              const currency = suggestions[safeActiveIndex];
              if (currency) selectCurrency(currency);
            } else if (event.key === "Escape") {
              setFocused(false);
            } else if (event.key === "Tab") {
              setFocused(false);
            }
          }}
          placeholder=" "
          required={required}
          autoComplete="off"
          role="combobox"
          aria-expanded={showList}
          aria-autocomplete="list"
          className="h-11 rounded-xl border-gray-400 bg-transparent px-3 pr-9 text-base uppercase placeholder:text-transparent focus-visible:border-[#CC0000] focus-visible:ring-[#CC0000]/20 md:text-base dark:bg-input/30"
        />
        <label
          htmlFor={id}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 px-1 text-gray-500 transition-all duration-150 group-focus-within:top-0 group-focus-within:bg-card group-focus-within:text-xs group-focus-within:text-gray-600 group-has-[input:not(:placeholder-shown)]:top-0 group-has-[input:not(:placeholder-shown)]:bg-card group-has-[input:not(:placeholder-shown)]:text-xs group-has-[input:not(:placeholder-shown)]:text-gray-600"
        >
          {label}
          {required ? " *" : ""}
        </label>
        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-gray-500" />
      </div>
      {showList ? (
        <ul
          role="listbox"
          aria-label="Подсказки валют"
          className="absolute inset-x-0 top-full z-40 mt-1 max-h-64 overflow-y-auto rounded-xl border border-gray-200 bg-white py-1 shadow-lg dark:border-white/10 dark:bg-[#18181b]"
        >
          {suggestions.map((currency, index) => (
            <li key={currency.code}>
              <button
                type="button"
                role="option"
                aria-selected={index === safeActiveIndex}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => selectCurrency(currency)}
                className={cn(
                  "flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-gray-800 hover:bg-gray-100 dark:text-gray-100 dark:hover:bg-white/10",
                  index === safeActiveIndex && "bg-gray-50 dark:bg-white/10",
                )}
              >
                <span className="w-12 shrink-0 font-mono text-xs font-semibold text-[#CC0000]">
                  {currency.code}
                </span>
                <span className="truncate">{currency.name}</span>
                <span className="ml-auto shrink-0 text-xs text-gray-500">
                  {currency.symbol}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export interface FloatingSelectOption {
  value: string;
  label: string;
  icon?: ReactNode;
}

export function FloatingSelect({
  id,
  label,
  value,
  onValueChange,
  options,
  required = false,
  emptyValue = "__none__",
}: {
  id: string;
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  options: FloatingSelectOption[];
  required?: boolean;
  emptyValue?: string;
}) {
  const effectiveValue = value || emptyValue;
  const selectedOption = options.find((option) => option.value === effectiveValue);
  const hasValue = selectedOption !== undefined;
  const selectedLabel = selectedOption?.label ?? "";
  return (
    <div className="group relative">
      <Select
        value={effectiveValue}
        onValueChange={(nextValue) => {
          // Radix при появлении асинхронных опций дергает onChange скрытого
          // нативного select пустой строкой — это не выбор пользователя.
          if (nextValue !== "") onValueChange(nextValue);
        }}
      >
        <SelectTrigger
          id={id}
          className="h-11 w-full rounded-xl border-gray-400 bg-transparent px-3 text-base shadow-none data-[size=default]:h-11 focus-visible:border-[#CC0000] focus-visible:ring-[#CC0000]/20 dark:bg-input/30 [&_svg:not([class*='text-'])]:text-gray-500"
        >
          <SelectValue placeholder=" ">
            {hasValue && selectedOption ? (
              <span className="flex min-w-0 items-center gap-2">
                {selectedOption.icon}
                <span className="truncate">{selectedLabel}</span>
              </span>
            ) : (
              " "
            )}
          </SelectValue>
        </SelectTrigger>
        <SelectContent position="popper" className="rounded-xl">
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              <span className="flex min-w-0 items-center gap-2">
                {option.icon}
                <span>{option.label}</span>
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-gray-500" />
      <label
        htmlFor={id}
        className={cn(
          "pointer-events-none absolute left-3 -translate-y-1/2 px-1 transition-all duration-150",
          hasValue
            ? "top-0 bg-card text-xs text-gray-600"
            : "top-1/2 text-base text-gray-500 group-focus-within:top-0 group-focus-within:bg-card group-focus-within:text-xs group-focus-within:text-gray-600",
        )}
      >
        {label}
        {required ? " *" : ""}
      </label>
    </div>
  );
}
