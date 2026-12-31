import { describe, expect, it } from "vitest";
import {
  collectVoiceSearches,
  formatVoiceMissesReport,
  isVoiceMissCandidate,
  parseVoiceSearchLine,
  summarizeVoiceMisses,
} from "@/lib/voice-misses";

describe("parseVoiceSearchLine", () => {
  it("разбирает строку журнала с маркером", () => {
    expect(
      parseVoiceSearchLine(
        'Dec 31 11:09:14 host bun[1]: [voice-search] {"query":"кукла барби","results":2}',
      ),
    ).toEqual({ query: "кукла барби", results: 2 });
  });

  it("игнорирует строки без маркера, битый JSON и неверные поля", () => {
    expect(parseVoiceSearchLine("обычная строка журнала")).toBeNull();
    expect(parseVoiceSearchLine("[voice-search] not json")).toBeNull();
    expect(parseVoiceSearchLine('[voice-search] {"query":"","results":0}')).toBeNull();
    expect(parseVoiceSearchLine('[voice-search] {"query":"кукла","results":-1}')).toBeNull();
    expect(parseVoiceSearchLine('[voice-search] {"query":"кукла","results":"0"}')).toBeNull();
  });
});

describe("summarizeVoiceMisses", () => {
  it("считает промахи и сортирует по частоте", () => {
    const entries = collectVoiceSearches([
      '[voice-search] {"query":"кукла барби","results":3}',
      '[voice-search] {"query":"дефа люси","results":0}',
      '[voice-search] {"query":"Дефа Люси","results":0}',
      '[voice-search] {"query":"монстер хай","results":0}',
    ]);
    const summary = summarizeVoiceMisses(entries);
    expect(summary).toMatchObject({ total: 4, found: 1, missesTotal: 3 });
    expect(summary.misses).toEqual([
      { query: "дефа люси", count: 2 },
      { query: "монстер хай", count: 1 },
    ]);
  });

  it("ограничивает top", () => {
    const entries = collectVoiceSearches([
      '[voice-search] {"query":"дефа люси","results":0}',
      '[voice-search] {"query":"монстер хай","results":0}',
    ]);
    expect(summarizeVoiceMisses(entries, { top: 1 }).misses).toHaveLength(1);
  });

  it("пустой список — нулевая сводка", () => {
    expect(summarizeVoiceMisses([])).toEqual({ total: 0, found: 0, missesTotal: 0, misses: [] });
  });
});

describe("isVoiceMissCandidate", () => {
  it("отбрасывает слишком короткие, длинные и многословные фразы", () => {
    expect(isVoiceMissCandidate("дефа люси")).toBe(true);
    expect(isVoiceMissCandidate("да")).toBe(false);
    expect(isVoiceMissCandidate("а".repeat(61))).toBe(false);
    expect(isVoiceMissCandidate("один два три четыре пять шесть семь")).toBe(false);
  });
});

describe("formatVoiceMissesReport", () => {
  it("содержит статистику, промахи и добавленные фразы", () => {
    const report = formatVoiceMissesReport(
      { total: 5, found: 3, missesTotal: 2, misses: [{ query: "дефа люси", count: 2 }] },
      { days: 7, generatedAt: new Date("2026-12-31T09:00:00Z"), appended: ["дефа люси"] },
    );
    expect(report).toContain("за 7 дн.");
    expect(report).toContain("Всего запросов: 5");
    expect(report).toContain("2×  дефа люси");
    expect(report).toContain("Добавлено в context-extra.txt (1)");
  });

  it("без промахов пишет явное сообщение", () => {
    const report = formatVoiceMissesReport(
      { total: 2, found: 2, missesTotal: 0, misses: [] },
      { days: 7, generatedAt: new Date("2026-12-31T09:00:00Z") },
    );
    expect(report).toContain("Промахов нет.");
  });
});
