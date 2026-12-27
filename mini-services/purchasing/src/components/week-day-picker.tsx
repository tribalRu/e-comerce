"use client";

// Выбор дней работы форвардера кликами по неделе (Пн–Вс).
// Хранит компактную строку: «Пн–Пт», «Пн, Ср, Пт».

import { WEEK_DAYS, parseWorkDays, toggleWorkDay } from "@/lib/work-schedule";
import { cn } from "@/lib/utils";

export function WeekDayPicker({
  id,
  value,
  onChange,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const selected = parseWorkDays(value);
  return (
    <div
      id={id}
      role="group"
      aria-label="Дни работы"
      className="mt-1.5 grid grid-cols-7 gap-1.5"
    >
      {WEEK_DAYS.map((day) => {
        const active = selected.has(day.index);
        return (
          <button
            key={day.index}
            type="button"
            aria-pressed={active}
            aria-label={day.label}
            title={day.label}
            onClick={() => onChange(toggleWorkDay(value, day.index))}
            className={cn(
              "flex h-11 items-center justify-center rounded-xl border text-sm font-semibold transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-[#CC0000]/20",
              active
                ? "border-[#CC0000] bg-[#CC0000] text-white shadow-xs hover:bg-[#A80000]"
                : "border-gray-300 bg-white text-gray-600 hover:border-[#CC0000]/50 hover:text-[#CC0000] dark:border-white/15 dark:bg-input/30 dark:text-gray-300 dark:hover:border-[#CC0000]/60",
            )}
          >
            {day.short}
          </button>
        );
      })}
    </div>
  );
}
