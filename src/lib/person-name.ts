// ФИО: только буквы (кириллица, латиница и др.), допускаются пробел, дефис и апостроф
const PERSON_NAME_RE = /^[\p{L}]+(?:[ '-’][\p{L}]+)*$/u;

export function isValidPersonName(value: string): boolean {
  return PERSON_NAME_RE.test(value.trim());
}
