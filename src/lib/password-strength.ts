// Простые пароли, которые нельзя пропускать даже при длине ≥10:
// словарные основы, чистые цифры, повторы и один класс символов.
// Используется и в форме (подсказка), и на сервере (Better Auth hook).

const COMMON = new Set([
  "1234567890",
  "123456789admin",
  "admin12345",
  "administrator",
  "password123",
  "password1234",
  "qwerty12345",
  "qwertyuiop",
  "iloveyou123",
  "letmein12345",
]);

const FORBIDDEN_PARTS = ["password", "qwerty", "admin", "123456", "abcdef", "letmein"];

/** Почему пароль слабый (null - достаточно надёжный). */
export function weakPasswordReason(value: string): string | null {
  const lower = value.toLowerCase();

  if (value.length < 10) return "Не короче 10 символов";
  if (COMMON.has(lower)) return "Слишком популярный пароль";
  if (FORBIDDEN_PARTS.some((part) => lower.includes(part))) {
    return "Не используйте «password», «admin», «qwerty» и подобное";
  }
  if (/^\d+$/.test(value)) return "Только цифры — добавьте буквы";
  if (/^(.)\1+$/.test(value)) return "Повтор одного символа";
  if (!/[a-zа-яё]/i.test(value) || !/\d/.test(value)) {
    return "Нужны и буквы, и цифры";
  }
  return null;
}

/**
 * Генератор для «ленивых»: криптостойкий пароль из безопасного алфавита
 * (без похожих 0/O/1/l/I) с буквами, цифрами и спецсимволом.
 */
export function generatePassword(length = 16): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*-_";
  const bytes = new Uint32Array(length);
  crypto.getRandomValues(bytes);
  return [...bytes].map((value) => alphabet[value % alphabet.length]).join("");
}
