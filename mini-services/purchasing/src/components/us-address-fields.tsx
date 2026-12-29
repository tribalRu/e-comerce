"use client";

// Поля адреса форвардера для США:
//   UsCityInput  — подсказки городов (Photon/Nominatim через админский API);
//   UsStateSelect — штат из справочника, значение «Название (КОД)»;
//   UsZipInput   — ZIP-коды выбранного города (Zippopotam.us), выбор/автозаполнение.
// Ошибки внешних сервисов не ломают форму: поля остаются обычным вводом.

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import type { UsCitySuggestion, UsStreetSuggestion } from "@/lib/geo-us";
import {
  US_STATES,
  normalizeUsStateValue,
  usStateCode,
  usStateLabel,
} from "@/lib/us-states";
import { cn } from "@/lib/utils";

const LIST_CLASS =
  "absolute inset-x-0 top-full z-40 mt-1 max-h-64 overflow-y-auto rounded-xl border border-gray-200 bg-white py-1 shadow-lg dark:border-white/10 dark:bg-[#18181b]";

const OPTION_CLASS =
  "flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-gray-800 hover:bg-gray-100 dark:text-gray-100 dark:hover:bg-white/10";

const ACTIVE_OPTION_CLASS = "bg-gray-50 dark:bg-white/10";

const FLOATING_INPUT_CLASS =
  "h-11 rounded-xl border-gray-400 bg-transparent px-3 pr-9 text-base placeholder:text-transparent focus-visible:border-[#CC0000] focus-visible:ring-[#CC0000]/20 md:text-base dark:bg-input/30";

const FLOATING_LABEL_CLASS =
  "pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 px-1 text-base text-gray-500 transition-all duration-150 group-focus-within:top-0 group-focus-within:bg-card group-focus-within:text-xs group-focus-within:text-gray-600 group-has-[input:not(:placeholder-shown)]:top-0 group-has-[input:not(:placeholder-shown)]:bg-card group-has-[input:not(:placeholder-shown)]:text-xs group-has-[input:not(:placeholder-shown)]:text-gray-600";

export function UsCityInput({
  id,
  label,
  value,
  onChange,
  onPick,
  required = false,
}: {
  id: string;
  label?: string;
  value: string;
  onChange: (value: string) => void;
  onPick: (suggestion: UsCitySuggestion) => void;
  required?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const [suggestions, setSuggestions] = useState<UsCitySuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (!focused) {
      setLoading(false);
      return;
    }
    const query = value.trim();
    if (query.length < 2) {
      setSuggestions([]);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    const timer = setTimeout(() => {
      fetch(`/api/admin/geo/us-cities?q=${encodeURIComponent(query)}`, {
        signal: controller.signal,
      })
        .then(async (response) => {
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          return (await response.json()) as { suggestions?: UsCitySuggestion[] };
        })
        .then((data) => {
          if (controller.signal.aborted) return;
          setSuggestions(Array.isArray(data.suggestions) ? data.suggestions : []);
          setActiveIndex(0);
        })
        .catch(() => {
          if (!controller.signal.aborted) setSuggestions([]);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [focused, value]);

  const showList = focused && suggestions.length > 0;
  const safeActiveIndex = Math.min(activeIndex, Math.max(0, suggestions.length - 1));

  const selectCity = (suggestion: UsCitySuggestion) => {
    onPick(suggestion);
    setFocused(false);
    setSuggestions([]);
    setActiveIndex(0);
  };

  return (
    <div className="group relative">
      <div className="relative">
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
              const suggestion = suggestions[safeActiveIndex];
              if (suggestion) selectCity(suggestion);
            } else if (event.key === "Escape" || event.key === "Tab") {
              setFocused(false);
            }
          }}
          required={required}
          placeholder=" "
          autoComplete="off"
          role="combobox"
          aria-expanded={showList}
          aria-autocomplete="list"
          aria-controls={`${id}-listbox`}
          className={FLOATING_INPUT_CLASS}
        />
        {loading ? (
          <Loader2 className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-gray-400" />
        ) : (
          <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-gray-500" />
        )}
      </div>
        {label ? (
          <label htmlFor={id} className={FLOATING_LABEL_CLASS}>
            {label}
            {required ? " *" : ""}
          </label>
        ) : null}
      {showList ? (
        <ul
          id={`${id}-listbox`}
          role="listbox"
          aria-label="Подсказки городов США"
          className={LIST_CLASS}
        >
          {suggestions.map((suggestion, index) => (
            <li key={`${suggestion.name}|${suggestion.stateCode}|${suggestion.zip}`}>
              <button
                type="button"
                role="option"
                aria-selected={index === safeActiveIndex}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => selectCity(suggestion)}
                className={cn(OPTION_CLASS, index === safeActiveIndex && ACTIVE_OPTION_CLASS)}
              >
                <span className="truncate font-medium">{suggestion.name}</span>
                <span className="ml-auto shrink-0 text-xs text-gray-500">
                  {usStateLabel(suggestion.state, suggestion.stateCode)}
                  {suggestion.zip ? ` · ${suggestion.zip}` : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function UsStreetInput({
  id,
  label,
  value,
  onChange,
  onPick,
  city,
  state,
  required = false,
}: {
  id: string;
  label?: string;
  value: string;
  onChange: (value: string) => void;
  onPick: (suggestion: UsStreetSuggestion) => void;
  city: string;
  state: string;
  required?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const [suggestions, setSuggestions] = useState<UsStreetSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (!focused) {
      setLoading(false);
      return;
    }
    const query = value.trim();
    if (query.length < 3 || !/[a-z]/i.test(query)) {
      setSuggestions([]);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ q: query, city, state });
      fetch(`/api/admin/geo/us-streets?${params.toString()}`, {
        signal: controller.signal,
      })
        .then(async (response) => {
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          return (await response.json()) as { suggestions?: UsStreetSuggestion[] };
        })
        .then((data) => {
          if (controller.signal.aborted) return;
          setSuggestions(Array.isArray(data.suggestions) ? data.suggestions : []);
          setActiveIndex(0);
        })
        .catch(() => {
          if (!controller.signal.aborted) setSuggestions([]);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 450);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [focused, value, city, state]);

  const showList = focused && suggestions.length > 0;
  const safeActiveIndex = Math.min(activeIndex, Math.max(0, suggestions.length - 1));

  const selectSuggestion = (suggestion: UsStreetSuggestion) => {
    onPick(suggestion);
    setFocused(false);
    setSuggestions([]);
    setActiveIndex(0);
  };

  return (
    <div className="group relative">
      <div className="relative">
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
              const suggestion = suggestions[safeActiveIndex];
              if (suggestion) selectSuggestion(suggestion);
            } else if (event.key === "Escape" || event.key === "Tab") {
              setFocused(false);
            }
          }}
          required={required}
          placeholder=" "
          autoComplete="off"
          role="combobox"
          aria-expanded={showList}
          aria-autocomplete="list"
          aria-controls={`${id}-listbox`}
          className={FLOATING_INPUT_CLASS}
        />
        {loading ? (
          <Loader2 className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-gray-400" />
        ) : (
          <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-gray-500" />
        )}
      </div>
        {label ? (
          <label htmlFor={id} className={FLOATING_LABEL_CLASS}>
            {label}
            {required ? " *" : ""}
          </label>
        ) : null}
      {showList ? (
        <ul
          id={`${id}-listbox`}
          role="listbox"
          aria-label="Подсказки адресов США"
          className={LIST_CLASS}
        >
          {suggestions.map((suggestion, index) => (
            <li key={`${suggestion.line1}|${suggestion.city}|${suggestion.zip}`}>
              <button
                type="button"
                role="option"
                aria-selected={index === safeActiveIndex}
                title={suggestion.label}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => selectSuggestion(suggestion)}
                className={cn(OPTION_CLASS, index === safeActiveIndex && ACTIVE_OPTION_CLASS)}
              >
                <span className="truncate font-medium">{suggestion.line1}</span>
                <span className="ml-auto shrink-0 text-xs text-gray-500">
                  {[suggestion.city, suggestion.stateCode, suggestion.zip]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function UsStateSelect({
  id,
  label,
  value,
  onChange,
  required = false,
}: {
  id: string;
  label?: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
}) {
  const normalized = value ? normalizeUsStateValue(value) : "";
  const options = useMemo(() => {
    const labels = US_STATES.map((state) => state.label);
    return normalized && !labels.includes(normalized) ? [normalized, ...labels] : labels;
  }, [normalized]);

  return (
    <div className="group relative">
      <select
        id={id}
        value={normalized}
        onChange={(event) => onChange(event.target.value)}
        required={required}
        className={cn(
          "flex h-11 w-full min-w-0 appearance-none rounded-xl border border-gray-400 bg-transparent px-3 pr-9 text-base shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-[#CC0000] focus-visible:ring-[3px] focus-visible:ring-[#CC0000]/20 dark:bg-input/30",
          normalized === "" && "text-muted-foreground",
        )}
      >
        <option value="" disabled>
          {" "}
        </option>
        {options.map((optionLabel) => (
          <option key={optionLabel} value={optionLabel}>
            {optionLabel}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-gray-500" />
      {label ? (
        <label
          htmlFor={id}
          className={cn(
            "pointer-events-none absolute left-3 -translate-y-1/2 px-1 transition-all duration-150",
            normalized
              ? "top-0 bg-card text-xs text-gray-600"
              : "top-1/2 text-base text-gray-500 group-focus-within:top-0 group-focus-within:bg-card group-focus-within:text-xs group-focus-within:text-gray-600",
          )}
        >
          {label}
          {required ? " *" : ""}
        </label>
      ) : null}
    </div>
  );
}


export function UsZipInput({
  id,
  label,
  value,
  onChange,
  state,
  city,
  required = false,
}: {
  id: string;
  label?: string;
  value: string;
  onChange: (value: string) => void;
  state: string;
  city: string;
  required?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const [zips, setZips] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const stateCode = usStateCode(state);
  const cityName = city.trim();

  useEffect(() => {
    const code = usStateCode(state);
    const name = city.trim();
    if (!code || name.length < 2) {
      setZips([]);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    const timer = setTimeout(() => {
      fetch(
        `/api/admin/geo/us-zips?state=${encodeURIComponent(code)}&city=${encodeURIComponent(name)}`,
        { signal: controller.signal },
      )
        .then(async (response) => {
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          return (await response.json()) as { zips?: string[] };
        })
        .then((data) => {
          if (controller.signal.aborted) return;
          const list = Array.isArray(data.zips) ? data.zips : [];
          setZips(list);
          setActiveIndex(0);
          if (list.length === 1 && value.trim() === "") onChange(list[0]);
        })
        .catch(() => {
          if (!controller.signal.aborted) setZips([]);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // Перезапрашиваем только при смене штата/города; текущий индекс не влияет
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, city]);

  const digits = value.replace(/\D/g, "");
  const visibleZips = useMemo(() => {
    if (!focused || digits.length < 2) return [];
    return zips
      .filter((zip) => zip.replace(/\D/g, "").startsWith(digits))
      .slice(0, 50);
  }, [digits, focused, zips]);

  const showList = visibleZips.length > 0;
  const safeActiveIndex = Math.min(activeIndex, Math.max(0, visibleZips.length - 1));

  const selectZip = (zip: string) => {
    onChange(zip);
    setFocused(false);
    setActiveIndex(0);
  };

  return (
    <div className="group relative">
      <div className="relative">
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
                Math.min(Math.max(0, visibleZips.length - 1), index + 1),
              );
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setActiveIndex((index) => Math.max(0, index - 1));
            } else if (event.key === "Enter" && showList) {
              event.preventDefault();
              const zip = visibleZips[safeActiveIndex];
              if (zip) selectZip(zip);
            } else if (event.key === "Escape" || event.key === "Tab") {
              setFocused(false);
            }
          }}
          required={required}
          placeholder=" "
          autoComplete="off"
          inputMode="numeric"
          role="combobox"
          aria-expanded={showList}
          aria-autocomplete="list"
          aria-controls={`${id}-listbox`}
          className={cn(FLOATING_INPUT_CLASS, digits.length > 0 && "font-mono")}
        />
        {loading ? (
          <Loader2 className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-gray-400" />
        ) : zips.length > 0 ? (
          <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-gray-500" />
        ) : null}
      </div>
        {label ? (
          <label htmlFor={id} className={FLOATING_LABEL_CLASS}>
            {label}
            {required ? " *" : ""}
          </label>
        ) : null}
      {showList ? (
        <ul
          id={`${id}-listbox`}
          role="listbox"
          aria-label="Индексы города"
          className={LIST_CLASS}
        >
          {visibleZips.map((zip, index) => (
            <li key={zip}>
              <button
                type="button"
                role="option"
                aria-selected={index === safeActiveIndex}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => selectZip(zip)}
                className={cn(
                  OPTION_CLASS,
                  "font-mono",
                  index === safeActiveIndex && ACTIVE_OPTION_CLASS,
                )}
              >
                {zip}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
