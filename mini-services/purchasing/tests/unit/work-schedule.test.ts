import { describe, expect, it } from "vitest";
import { formatWorkDays, parseWorkDays, toggleWorkDay } from "@/lib/work-schedule";

describe("дни работы форвардера", () => {
  it("разбирает диапазоны и списки, сокращения и полные названия", () => {
    expect([...parseWorkDays("Пн–Пт")].sort()).toEqual([0, 1, 2, 3, 4]);
    expect([...parseWorkDays("пн - пт")].sort()).toEqual([0, 1, 2, 3, 4]);
    expect([...parseWorkDays("Пн, Ср, Пт")].sort()).toEqual([0, 2, 4]);
    expect([...parseWorkDays("Пн–Ср, Пт")].sort()).toEqual([0, 1, 2, 4]);
    expect([...parseWorkDays("понедельник — воскресенье")].sort()).toEqual([
      0, 1, 2, 3, 4, 5, 6,
    ]);
    expect([...parseWorkDays("Mon-Fri")].sort()).toEqual([0, 1, 2, 3, 4]);
    expect([...parseWorkDays("")].length).toBe(0);
    expect([...parseWorkDays("без графика")].length).toBe(0);
  });

  it("собирает компактную строку с диапазонами", () => {
    expect(formatWorkDays([0, 1, 2, 3, 4])).toBe("Пн–Пт");
    expect(formatWorkDays([0, 2, 4])).toBe("Пн, Ср, Пт");
    expect(formatWorkDays([5, 6])).toBe("Сб–Вс");
    expect(formatWorkDays([0, 1, 2, 3, 4, 5, 6])).toBe("Пн–Вс");
    expect(formatWorkDays([])).toBe("");
    expect(formatWorkDays([6, 4, 0, 2])).toBe("Пн, Ср, Пт, Вс");
  });

  it("переключает день и нормализует старую запись", () => {
    expect(toggleWorkDay("Пн–Пт", 5)).toBe("Пн–Сб");
    expect(toggleWorkDay("Пн–Пт", 4)).toBe("Пн–Чт");
    expect(toggleWorkDay("", 0)).toBe("Пн");
    expect(formatWorkDays(parseWorkDays("Пн-Пт"))).toBe("Пн–Пт");
  });
});
