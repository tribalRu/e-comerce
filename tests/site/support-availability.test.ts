import { describe, expect, it } from "vitest";
import {
  defaultSupportSchedule,
  evaluateSupportAvailability,
  formatSupportSchedule,
  parseSupportSchedule,
  validateSupportSchedule,
} from "@/lib/support/availability";

const MON_10_MSK = new Date("2026-12-28T07:00:00Z"); // Пн, 10:00 Москва
const MON_19_MSK = new Date("2026-12-28T16:00:00Z"); // Пн, 19:00 Москва
const SUN_12_MSK = new Date("2026-12-27T09:00:00Z"); // Вс, 12:00 Москва

describe("расписание поддержки", () => {
  it("дефолт: Пн–Пт 10:00–19:00, выходные закрыты, чат выключен", () => {
    const schedule = defaultSupportSchedule();
    expect(schedule.timezone).toBe("Europe/Moscow");
    expect(schedule.days.mon).toEqual({ enabled: true, start: "10:00", end: "19:00" });
    expect(schedule.days.sun).toEqual({ enabled: false, start: "10:00", end: "19:00" });
    expect(formatSupportSchedule(schedule)).toBe("Пн–Пт 10:00–19:00, Сб–Вс выходной");
    expect(evaluateSupportAvailability({ enabled: false, schedule, now: MON_10_MSK }))
      .toMatchObject({ enabled: false, available: false });
  });

  it("доступно внутри интервала [start, end) в московском времени", () => {
    const schedule = defaultSupportSchedule();
    expect(evaluateSupportAvailability({ enabled: true, schedule, now: MON_10_MSK }).available).toBe(true);
    expect(evaluateSupportAvailability({ enabled: true, schedule, now: MON_19_MSK }).available).toBe(false);
    expect(evaluateSupportAvailability({ enabled: true, schedule, now: SUN_12_MSK }).available).toBe(false);
  });

  it("пустой или битый JSON → дефолт; невалидный день → дефолт дня", () => {
    expect(parseSupportSchedule("")).toEqual(defaultSupportSchedule());
    expect(parseSupportSchedule("not json")).toEqual(defaultSupportSchedule());
    expect(parseSupportSchedule("{}")).toEqual(defaultSupportSchedule());
    const broken = defaultSupportSchedule();
    broken.days.mon = { enabled: true, start: "19:00", end: "10:00" };
    expect(parseSupportSchedule(JSON.stringify(broken)).days.mon).toEqual({ enabled: true, start: "10:00", end: "19:00" });
  });

  it("строгая валидация PATCH: все дни, HH:MM, start < end", () => {
    const valid = defaultSupportSchedule();
    expect(validateSupportSchedule(valid)).toEqual(valid);
    expect(validateSupportSchedule({ timezone: "UTC", days: valid.days })).toBeNull();
    expect(validateSupportSchedule({ timezone: "Europe/Moscow", days: { mon: valid.days.mon } })).toBeNull();
    expect(validateSupportSchedule({
      timezone: "Europe/Moscow",
      days: { ...valid.days, mon: { enabled: true, start: "19:00", end: "10:00" } },
    })).toBeNull();
    expect(validateSupportSchedule({
      timezone: "Europe/Moscow",
      days: { ...valid.days, mon: { enabled: true, start: "9:00", end: "19:00" } },
    })).toBeNull();
  });

  it("строгая валидация: лишние и недостающие поля → null", () => {
    const valid = defaultSupportSchedule();
    expect(validateSupportSchedule({ ...valid, extra: true })).toBeNull();
    expect(validateSupportSchedule({ timezone: valid.timezone })).toBeNull();
    expect(validateSupportSchedule({
      ...valid,
      days: { ...valid.days, mon: { ...valid.days.mon, extra: true } },
    })).toBeNull();
    expect(validateSupportSchedule({
      ...valid,
      days: { ...valid.days, mon: { enabled: true, start: "10:00" } },
    })).toBeNull();
    expect(validateSupportSchedule({
      ...valid,
      days: { ...valid.days, mon: { enabled: true, start: "24:00", end: "25:00" } },
    })).toBeNull();
    expect(validateSupportSchedule({ ...valid, days: { ...valid.days, mon: { ...valid.days.mon, enabled: "yes" } } })).toBeNull();
  });
});
