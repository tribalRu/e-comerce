// Дни работы форвардера: разбор старой строки («Пн–Пт», «Пн, Ср»)
// и сборка компактной строки из выбранных дней недели.

export const WEEK_DAYS = [
  { index: 0, short: "Пн", label: "Понедельник" },
  { index: 1, short: "Вт", label: "Вторник" },
  { index: 2, short: "Ср", label: "Среда" },
  { index: 3, short: "Чт", label: "Четверг" },
  { index: 4, short: "Пт", label: "Пятница" },
  { index: 5, short: "Сб", label: "Суббота" },
  { index: 6, short: "Вс", label: "Воскресенье" },
] as const;

const DAY_ALIASES: Record<string, number> = {
  пн: 0,
  понедельник: 0,
  mon: 0,
  monday: 0,
  вт: 1,
  вторник: 1,
  tue: 1,
  tues: 1,
  tuesday: 1,
  ср: 2,
  среда: 2,
  wed: 2,
  wednesday: 2,
  чт: 3,
  четверг: 3,
  thu: 3,
  thur: 3,
  thurs: 3,
  thursday: 3,
  пт: 4,
  пятница: 4,
  fri: 4,
  friday: 4,
  сб: 5,
  суббота: 5,
  sat: 5,
  saturday: 5,
  вс: 6,
  воскресенье: 6,
  sun: 6,
  sunday: 6,
};

const DAY_TOKEN =
  "(?:понедельник|воскресенье|пятница|суббота|вторник|четверг|среда|" +
  "monday|tuesday|wednesday|thursday|friday|saturday|sunday|" +
  "mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun|" +
  "пн|вт|ср|чт|пт|сб|вс)";

const RANGE_RE = new RegExp(
  `(?<![\\p{L}])(${DAY_TOKEN})\\s*(?:[-–—]|по)\\s*(${DAY_TOKEN})(?![\\p{L}])`,
  "giu",
);
const SINGLE_RE = new RegExp(`(?<![\\p{L}])(${DAY_TOKEN})(?![\\p{L}])`, "giu");

function aliasToIndex(token: string): number | undefined {
  return DAY_ALIASES[token.toLowerCase()];
}

/** Дни недели из строки «Пн–Пт», «Пн, Ср, Пт», «понедельник — пятница». */
export function parseWorkDays(value: string): Set<number> {
  const days = new Set<number>();
  const normalized = value.trim().toLowerCase().replace(/ё/g, "е");
  if (!normalized) return days;

  for (const match of normalized.matchAll(RANGE_RE)) {
    const start = aliasToIndex(match[1]);
    const end = aliasToIndex(match[2]);
    if (start === undefined || end === undefined) continue;
    let current = start;
    for (let guard = 0; guard < 7; guard += 1) {
      days.add(current);
      if (current === end) break;
      current = (current + 1) % 7;
    }
  }

  const rest = normalized.replace(RANGE_RE, " ");
  for (const match of rest.matchAll(SINGLE_RE)) {
    const index = aliasToIndex(match[1]);
    if (index !== undefined) days.add(index);
  }
  return days;
}

/** Собрать компактную строку: [0..4] → «Пн–Пт», [0,2,4] → «Пн, Ср, Пт». */
export function formatWorkDays(days: Iterable<number>): string {
  const sorted = [...new Set(days)]
    .filter((day) => Number.isInteger(day) && day >= 0 && day < 7)
    .sort((a, b) => a - b);
  const parts: string[] = [];
  let index = 0;
  while (index < sorted.length) {
    let end = index;
    while (end + 1 < sorted.length && sorted[end + 1] === sorted[end] + 1) end += 1;
    if (end > index) {
      parts.push(`${WEEK_DAYS[sorted[index]].short}–${WEEK_DAYS[sorted[end]].short}`);
    } else {
      parts.push(WEEK_DAYS[sorted[index]].short);
    }
    index = end + 1;
  }
  return parts.join(", ");
}

/** Переключить один день в строке расписания. */
export function toggleWorkDay(value: string, dayIndex: number): string {
  const days = parseWorkDays(value);
  if (days.has(dayIndex)) days.delete(dayIndex);
  else days.add(dayIndex);
  return formatWorkDays(days);
}
