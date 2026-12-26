// Расписание чата поддержки: часы работы по Москве и доступность [start, end).
// Хранится JSON-строкой в SiteSettings (singleton id = 1).

import { db } from "@/lib/db";

export const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export type SupportScheduleDay = { enabled: boolean; start: string; end: string };
export type SupportSchedule = {
  timezone: "Europe/Moscow";
  days: Record<Weekday, SupportScheduleDay>;
};
export type SupportAvailability = {
  enabled: boolean;
  available: boolean;
  scheduleText: string;
};

const WEEKDAY_LABELS: Record<Weekday, string> = {
  mon: "Пн",
  tue: "Вт",
  wed: "Ср",
  thu: "Чт",
  fri: "Пт",
  sat: "Сб",
  sun: "Вс",
};

const SHORT_WEEKDAYS: Record<string, Weekday> = {
  Mon: "mon",
  Tue: "tue",
  Wed: "wed",
  Thu: "thu",
  Fri: "fri",
  Sat: "sat",
  Sun: "sun",
};

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const WORKDAY: SupportScheduleDay = { enabled: true, start: "10:00", end: "19:00" };
const DAY_OFF: SupportScheduleDay = { enabled: false, start: "10:00", end: "19:00" };

function copyDay(day: SupportScheduleDay): SupportScheduleDay {
  return { enabled: day.enabled, start: day.start, end: day.end };
}

/** Расписание по умолчанию: Пн–Пт 10:00–19:00, Сб–Вс выходной. */
export function defaultSupportSchedule(): SupportSchedule {
  return {
    timezone: "Europe/Moscow",
    days: {
      mon: copyDay(WORKDAY),
      tue: copyDay(WORKDAY),
      wed: copyDay(WORKDAY),
      thu: copyDay(WORKDAY),
      fri: copyDay(WORKDAY),
      sat: copyDay(DAY_OFF),
      sun: copyDay(DAY_OFF),
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const ownKeys = Object.keys(value);
  return (
    ownKeys.length === keys.length &&
    keys.every((key) => Object.prototype.hasOwnProperty.call(value, key))
  );
}

function validateDay(input: unknown): SupportScheduleDay | null {
  if (!isRecord(input) || !hasExactKeys(input, ["enabled", "start", "end"])) return null;
  const { enabled, start, end } = input;
  if (typeof enabled !== "boolean") return null;
  if (typeof start !== "string" || typeof end !== "string") return null;
  if (!TIME_PATTERN.test(start) || !TIME_PATTERN.test(end) || start >= end) return null;
  return { enabled, start, end };
}

/** Строгая проверка расписания из PATCH: ровно 7 дней, HH:MM, start < end. */
export function validateSupportSchedule(input: unknown): SupportSchedule | null {
  if (!isRecord(input) || !hasExactKeys(input, ["timezone", "days"])) return null;
  if (input.timezone !== "Europe/Moscow") return null;
  if (!isRecord(input.days) || !hasExactKeys(input.days, WEEKDAYS)) return null;

  const days = {} as Record<Weekday, SupportScheduleDay>;
  for (const weekday of WEEKDAYS) {
    const day = validateDay(input.days[weekday]);
    if (!day) return null;
    days[weekday] = day;
  }
  return { timezone: "Europe/Moscow", days };
}

/** Разбор JSON из БД: битые/отсутствующие дни заменяются дефолтом по дням. */
export function parseSupportSchedule(json: string): SupportSchedule {
  const schedule = defaultSupportSchedule();
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return schedule;
  }
  if (!isRecord(parsed) || !isRecord(parsed.days)) return schedule;
  for (const weekday of WEEKDAYS) {
    const day = validateDay(parsed.days[weekday]);
    if (day) schedule.days[weekday] = day;
  }
  return schedule;
}

function sameDay(a: SupportScheduleDay, b: SupportScheduleDay): boolean {
  return a.enabled === b.enabled && a.start === b.start && a.end === b.end;
}

/** Человекочитаемое расписание: «Пн–Пт 10:00–19:00, Сб–Вс выходной». */
export function formatSupportSchedule(schedule: SupportSchedule): string {
  const groups: Array<{ first: Weekday; last: Weekday; day: SupportScheduleDay }> = [];
  for (const weekday of WEEKDAYS) {
    const day = schedule.days[weekday];
    const last = groups[groups.length - 1];
    if (last && sameDay(last.day, day)) {
      last.last = weekday;
    } else {
      groups.push({ first: weekday, last: weekday, day });
    }
  }
  return groups
    .map(({ first, last, day }) => {
      const label =
        first === last
          ? WEEKDAY_LABELS[first]
          : `${WEEKDAY_LABELS[first]}–${WEEKDAY_LABELS[last]}`;
      return day.enabled ? `${label} ${day.start}–${day.end}` : `${label} выходной`;
    })
    .join(", ");
}

function currentWeekdayAndTime(
  timezone: SupportSchedule["timezone"],
  now: Date,
): { weekday: Weekday; time: string } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((item) => item.type === type)?.value ?? "";
  const weekday = SHORT_WEEKDAYS[part("weekday")];
  const hour = part("hour");
  const minute = part("minute");
  if (!weekday || !hour || !minute) {
    throw new Error("Не удалось определить день недели и время по расписанию");
  }
  return { weekday, time: `${hour}:${minute}` };
}

/** Доступен ли чат сейчас: enabled && день включён && start <= время < end. */
export function evaluateSupportAvailability({
  enabled,
  schedule,
  now,
}: {
  enabled: boolean;
  schedule: SupportSchedule;
  now: Date;
}): SupportAvailability {
  const { weekday, time } = currentWeekdayAndTime(schedule.timezone, now);
  const day = schedule.days[weekday];
  return {
    enabled,
    available: enabled && day.enabled && day.start <= time && time < day.end,
    scheduleText: formatSupportSchedule(schedule),
  };
}

/** Текущие настройки поддержки из SiteSettings; нет строки — выключено и дефолт. */
export async function getSupportSettings(
  now: Date = new Date(),
): Promise<SupportAvailability & { schedule: SupportSchedule }> {
  const row = await db.siteSettings.findUnique({ where: { id: 1 } });
  const enabled = row?.supportChatEnabled ?? false;
  const schedule = row ? parseSupportSchedule(row.supportSchedule) : defaultSupportSchedule();
  return {
    ...evaluateSupportAvailability({ enabled, schedule, now }),
    schedule,
  };
}

/** Сохраняет настройки поддержки в SiteSettings (id = 1) и возвращает доступность. */
export async function saveSupportSettings({
  enabled,
  schedule,
}: {
  enabled: boolean;
  schedule: SupportSchedule;
}): Promise<SupportAvailability & { schedule: SupportSchedule }> {
  const validated = validateSupportSchedule(schedule);
  if (!validated) {
    throw new Error("Некорректное расписание поддержки");
  }
  await db.siteSettings.upsert({
    where: { id: 1 },
    create: {
      id: 1,
      supportChatEnabled: enabled,
      supportSchedule: JSON.stringify(validated),
    },
    update: {
      supportChatEnabled: enabled,
      supportSchedule: JSON.stringify(validated),
    },
  });
  return {
    ...evaluateSupportAvailability({ enabled, schedule: validated, now: new Date() }),
    schedule: validated,
  };
}
