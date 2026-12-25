import { describe, expect, it } from "vitest";
import { isValidPersonName } from "@/lib/person-name";

describe("ФИО", () => {
  it("пропускает буквы, пробел, дефис и апостроф", () => {
    expect(isValidPersonName("Иванов")).toBe(true);
    expect(isValidPersonName("Иван")).toBe(true);
    expect(isValidPersonName("Петров-Водкин")).toBe(true);
    expect(isValidPersonName("Анна Мария")).toBe(true);
    expect(isValidPersonName("О'Коннор")).toBe(true);
    expect(isValidPersonName("John Smith")).toBe(true);
  });

  it("отклоняет цифры и случайные символы", () => {
    expect(isValidPersonName("Иванов123")).toBe(false);
    expect(isValidPersonName("Иван!")).toBe(false);
    expect(isValidPersonName("@#$")).toBe(false);
    expect(isValidPersonName("---")).toBe(false);
    expect(isValidPersonName("")).toBe(false);
  });
});
