import { describe, expect, it } from "vitest";
import {
  formatPhone,
  formatPhoneInput,
  isCompletePhone,
  phoneDigits,
} from "@/lib/phone";

describe("маска телефона", () => {
  it("форматирует цифры по мере ввода", () => {
    expect(formatPhoneInput("9")).toBe("+7 (9");
    expect(formatPhoneInput("9991")).toBe("+7 (999) 1");
    expect(formatPhoneInput("9991234567")).toBe("+7 (999) 123-45-67");
  });

  it("заменяет ведущую 8 на +7 и не даёт ввести больше 10 цифр", () => {
    expect(formatPhoneInput("8 (123) 123-45-67")).toBe("+7 (123) 123-45-67");
    expect(formatPhoneInput("79991234567999")).toBe("+7 (999) 123-45-67");
  });

  it("пустое значение остаётся пустым, а «8» превращается в +7", () => {
    expect(formatPhoneInput("")).toBe("");
    expect(formatPhoneInput("8")).toBe("+7");
  });

  it("проверяет ровно 10 цифр номера", () => {
    expect(isCompletePhone("+7 (999) 123-45-67")).toBe(true);
    expect(isCompletePhone("8 (999) 123-45-67")).toBe(true);
    expect(isCompletePhone("+7 (999) 123-45")).toBe(false);
    expect(phoneDigits("+79991234567")).toBe("9991234567");
  });

  it("форматирует сохранённый номер", () => {
    expect(formatPhone("+79991234567")).toBe("+7 (999) 123-45-67");
    expect(formatPhone("8 999 123 45 67")).toBe("+7 (999) 123-45-67");
  });
});
