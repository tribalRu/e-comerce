"use client";

// Android-подобный 24-часовой выбор времени на одном циферблате.
// Часы: наружное кольцо 00, 13…23 и внутреннее 1…12.
// Минуты: на том же круге 00, 05…55 с делениями.
// Выбор часа переключает на минуты; выбор минут применяет время.

import { useState, type MouseEvent } from "react";
import { Clock3 } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

const CX = 120;
const CY = 120;
const RING_RADIUS = 112;
const OUTER_RADIUS = 88;
const INNER_RADIUS = 54;
const RING_THRESHOLD = 71;
const INNER_RING_RADIUS = 68;

const MINUTE_LABELS = ["00", "05", "10", "15", "20", "25", "30", "35", "40", "45", "50", "55"];

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function parseTime(value: string): { hour: number; minute: number } | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return { hour, minute };
}

function pointAt(angleDeg: number, radius: number): { x: number; y: number } {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: CX + Math.cos(rad) * radius, y: CY + Math.sin(rad) * radius };
}

export function TimeDialPicker({
  id,
  label,
  value,
  onChange,
  defaultTime = "09:00",
  align = "start",
}: {
  id?: string;
  label?: string;
  value: string;
  onChange: (value: string) => void;
  defaultTime?: string;
  align?: "start" | "center" | "end";
}) {
  const [open, setOpen] = useState(false);
  const [hour, setHour] = useState(9);
  const [minute, setMinute] = useState(0);
  const [mode, setMode] = useState<"hours" | "minutes">("hours");

  const hourIsInner = hour >= 1 && hour <= 12;
  const activeHourIndex = hour % 12;

  const handleOpenChange = (next: boolean) => {
    if (next) {
      const parsed = parseTime(value) ?? parseTime(defaultTime) ?? { hour: 9, minute: 0 };
      setHour(parsed.hour);
      setMinute(parsed.minute);
      setMode("hours");
    }
    setOpen(next);
  };

  const apply = (nextHour = hour, nextMinute = minute) => {
    onChange(`${pad(nextHour)}:${pad(nextMinute)}`);
    setOpen(false);
  };

  const handleDialClick = (event: MouseEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const x = ((event.clientX - rect.left) / rect.width) * 240 - CX;
    const y = ((event.clientY - rect.top) / rect.height) * 240 - CY;
    const radius = Math.hypot(x, y);
    if (radius < 20) return;
    let angle = (Math.atan2(y, x) * 180) / Math.PI + 90;
    angle = ((angle % 360) + 360) % 360;
    if (mode === "hours") {
      const index = Math.round(angle / 30) % 12;
      if (radius >= RING_THRESHOLD) {
        // Наружное кольцо: 00 и 13…23
        setHour(index === 0 ? 0 : index + 12);
      } else {
        // Внутреннее кольцо: 1…12
        setHour(index === 0 ? 12 : index);
      }
      setMode("minutes");
    } else {
      const nextMinute = Math.round(angle / 6) % 60;
      setMinute(nextMinute);
      apply(hour, nextMinute);
    }
  };

  const selectedAngle = mode === "hours" ? activeHourIndex * 30 : minute * 6;
  const selectedRadius =
    mode === "hours" ? (hourIsInner ? INNER_RADIUS : OUTER_RADIUS) : OUTER_RADIUS;
  const selectedPoint = pointAt(selectedAngle, selectedRadius);

  return (
    <div className={cn(label && "group relative")}>
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          className={cn(
            "flex h-11 w-full items-center justify-between rounded-xl border border-gray-400 bg-transparent px-3 text-base shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-[#CC0000] focus-visible:ring-[3px] focus-visible:ring-[#CC0000]/20 dark:bg-input/30",
            "data-[state=open]:border-[#CC0000] data-[state=open]:ring-[3px] data-[state=open]:ring-[#CC0000]/20",
          )}
        >
          <span className={cn("tabular-nums", value ? "font-mono" : "text-muted-foreground")}>
            {value || (label ? "" : "--:--")}
          </span>
          <Clock3 className="size-4 text-gray-500" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent align={align} sideOffset={6} className="z-[60] w-72 rounded-xl p-3">
        <div className="mb-1 flex items-center justify-between gap-2">
          <div className="flex items-center font-mono text-xl font-semibold tabular-nums">
            <button
              type="button"
              onClick={() => setMode("hours")}
              aria-label="Выбрать часы"
              className={cn(
                "rounded-md px-1.5 py-0.5 transition-colors",
                mode === "hours"
                  ? "bg-[#FCE8E8] text-[#CC0000] dark:bg-[#CC0000]/20"
                  : "text-gray-500 hover:bg-gray-100 dark:hover:bg-white/10",
              )}
            >
              {pad(hour)}
            </button>
            <span className="px-0.5 text-gray-400">:</span>
            <button
              type="button"
              onClick={() => setMode("minutes")}
              aria-label="Выбрать минуты"
              className={cn(
                "rounded-md px-1.5 py-0.5 transition-colors",
                mode === "minutes"
                  ? "bg-[#FCE8E8] text-[#CC0000] dark:bg-[#CC0000]/20"
                  : "text-gray-500 hover:bg-gray-100 dark:hover:bg-white/10",
              )}
            >
              {pad(minute)}
            </button>
          </div>
          <div className="flex items-center gap-0.5 rounded-full border border-gray-200 p-0.5 dark:border-white/15">
            <button
              type="button"
              onClick={() => setMode("hours")}
              className={cn(
                "rounded-full px-2.5 py-1 text-xs font-medium transition-colors",
                mode === "hours"
                  ? "bg-[#CC0000] text-white"
                  : "text-gray-500 hover:text-gray-900 dark:hover:text-gray-200",
              )}
            >
              Часы
            </button>
            <button
              type="button"
              onClick={() => setMode("minutes")}
              className={cn(
                "rounded-full px-2.5 py-1 text-xs font-medium transition-colors",
                mode === "minutes"
                  ? "bg-[#CC0000] text-white"
                  : "text-gray-500 hover:text-gray-900 dark:hover:text-gray-200",
              )}
            >
              Минуты
            </button>
          </div>
        </div>

        <p className="mb-1 text-center text-xs text-gray-500">
          {mode === "hours" ? "Выберите час (24 часа)" : "Выберите минуты"}
        </p>

        <svg
          viewBox="0 0 240 240"
          className="mx-auto block size-56 cursor-pointer touch-none select-none"
          role="application"
          aria-label={mode === "hours" ? "Циферблат: выбор часов" : "Циферблат: выбор минут"}
          onClick={handleDialClick}
        >
          <circle
            cx={CX}
            cy={CY}
            r={RING_RADIUS}
            className="fill-gray-50 stroke-gray-200 dark:fill-white/5 dark:stroke-white/10"
            strokeWidth="1.5"
          />
          <circle
            cx={CX}
            cy={CY}
            r={INNER_RING_RADIUS}
            fill="none"
            strokeWidth="1"
            className="pointer-events-none stroke-gray-200/80 dark:stroke-white/10"
          />
          <line
            x1={CX}
            y1={CY}
            x2={selectedPoint.x}
            y2={selectedPoint.y}
            stroke="#CC0000"
            strokeWidth="2"
            className="pointer-events-none"
          />
          <circle
            cx={selectedPoint.x}
            cy={selectedPoint.y}
            r={mode === "hours" && hourIsInner ? 12 : 14}
            fill="#CC0000"
            className="pointer-events-none"
          />

          {mode === "hours" ? (
            <>
              {Array.from({ length: 12 }, (_, index) => {
                const hourValue = index === 0 ? 0 : index + 12;
                const point = pointAt(index * 30, OUTER_RADIUS);
                const active = !hourIsInner && index === activeHourIndex;
                return (
                  <text
                    key={`outer-${hourValue}`}
                    x={point.x}
                    y={point.y}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize="12"
                    fontWeight={active ? 700 : 500}
                    fill={active ? "#FFFFFF" : undefined}
                    className={cn(
                      "pointer-events-none",
                      !active && "fill-gray-700 dark:fill-gray-200",
                    )}
                  >
                    {pad(hourValue)}
                  </text>
                );
              })}
              {Array.from({ length: 12 }, (_, index) => {
                const hourValue = index === 0 ? 12 : index;
                const point = pointAt(index * 30, INNER_RADIUS);
                const active = hourIsInner && index === activeHourIndex;
                return (
                  <text
                    key={`inner-${hourValue}`}
                    x={point.x}
                    y={point.y}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize="11"
                    fontWeight={active ? 700 : 500}
                    fill={active ? "#FFFFFF" : undefined}
                    className={cn(
                      "pointer-events-none",
                      !active && "fill-gray-600 dark:fill-gray-300",
                    )}
                  >
                    {hourValue}
                  </text>
                );
              })}
            </>
          ) : (
            <>
              {Array.from({ length: 60 }, (_, m) => {
                const major = m % 5 === 0;
                const inner = pointAt(m * 6, major ? 94 : 100);
                const outer = pointAt(m * 6, 106);
                return (
                  <line
                    key={m}
                    x1={inner.x}
                    y1={inner.y}
                    x2={outer.x}
                    y2={outer.y}
                    strokeWidth={major ? 1.5 : 1}
                    className={cn(
                      "pointer-events-none",
                      major
                        ? "stroke-gray-400 dark:stroke-white/30"
                        : "stroke-gray-300 dark:stroke-white/15",
                    )}
                  />
                );
              })}
              {MINUTE_LABELS.map((label, index) => {
                const minuteValue = index * 5;
                const point = pointAt(index * 30, OUTER_RADIUS);
                const active = minute === minuteValue;
                return (
                  <text
                    key={label}
                    x={point.x}
                    y={point.y}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize="12"
                    fontWeight={active ? 700 : 500}
                    fill={active ? "#FFFFFF" : undefined}
                    className={cn(
                      "pointer-events-none",
                      !active && "fill-gray-700 dark:fill-gray-200",
                    )}
                  >
                    {label}
                  </text>
                );
              })}
            </>
          )}

          <circle cx={CX} cy={CY} r="4" fill="#CC0000" className="pointer-events-none" />
        </svg>

        <div className="mt-2 flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              onChange("");
              setOpen(false);
            }}
            className="rounded-full px-2 py-1 text-xs font-medium text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-900 dark:hover:bg-white/10 dark:hover:text-gray-200"
          >
            Очистить
          </button>
          <button
            type="button"
            onClick={() => apply()}
            className="rounded-full bg-[#CC0000] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#A80000]"
          >
            Готово
          </button>
        </div>
      </PopoverContent>
    </Popover>
    {label ? (
      <label
        htmlFor={id}
        className={cn(
          "pointer-events-none absolute left-3 -translate-y-1/2 bg-background px-1 transition-all duration-150",
          value || open ? "top-0 text-xs text-gray-600" : "top-1/2 text-base text-gray-500",
        )}
      >
        {label}
      </label>
    ) : null}
    </div>
  );
}
