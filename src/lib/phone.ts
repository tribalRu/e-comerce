// Маска телефона РФ: +7 (999) 123-45-67.
// Ведущая 8 заменяется на +7: «8 (123) 123-45-67» -> «+7 (123) 123-45-67».

const NATIONAL_DIGITS = 10;

/** 10 цифр номера без кода страны (ведущие 7/8 отбрасываются) */
export function phoneDigits(value: string): string {
  let digits = value.replace(/\D/g, "");
  if (digits.startsWith("8") || digits.startsWith("7")) digits = digits.slice(1);
  return digits.slice(0, NATIONAL_DIGITS);
}

/** Маска для поля ввода: пустое остаётся пустым, ввод форматируется по мере набора */
export function formatPhoneInput(value: string): string {
  const allDigits = value.replace(/\D/g, "");
  if (!allDigits) return "";
  const digits = phoneDigits(value);
  if (!digits) return "+7";
  let result = `+7 (${digits.slice(0, 3)}`;
  if (digits.length > 3) result += `) ${digits.slice(3, 6)}`;
  if (digits.length > 6) result += `-${digits.slice(6, 8)}`;
  if (digits.length > 8) result += `-${digits.slice(8, 10)}`;
  return result;
}

/** Отображение сохранённого номера по маске */
export function formatPhone(value: string): string {
  return formatPhoneInput(value);
}

/** Проверка количества введённых цифр: ровно 10 после кода страны */
export function isCompletePhone(value: string): boolean {
  return phoneDigits(value).length === NATIONAL_DIGITS;
}
