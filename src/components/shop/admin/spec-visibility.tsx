"use client";

// Видимость полей формы товара по шаблону бренда.
//
// SpecField/SpecOptionField скрываются сами, если их поле не входит в шаблон:
// ключ реестра определяется по id ("pe-spec-haircolor" → hairColor), поэтому
// разметку десятков полей менять не нужно. Нет шаблона или ключ не распознан -
// поле показывается (поведение по умолчанию).

import { createContext, useContext, type ReactNode } from "react";
import { SPEC_LABELS } from "../types";

const VisibleSpecFieldsContext = createContext<Set<string> | null>(null);
// Показывать ли пустые поля характеристик (по умолчанию да - при создании товара)
const ShowEmptyValuesContext = createContext(true);

export function VisibleSpecFieldsProvider({
  fields,
  showEmptyValues = true,
  children,
}: {
  /** null — показывать все поля */
  fields: Set<string> | null;
  /** false — пустые поля скрыты за кнопкой «Добавить пустые поля» */
  showEmptyValues?: boolean;
  children: ReactNode;
}) {
  return (
    <VisibleSpecFieldsContext.Provider value={fields}>
      <ShowEmptyValuesContext.Provider value={showEmptyValues}>
        {children}
      </ShowEmptyValuesContext.Provider>
    </VisibleSpecFieldsContext.Provider>
  );
}

/** Нормализация для сопоставления id и ключа: только строчные буквы и цифры. */
function normalizeKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

const KEYS = Object.keys(SPEC_LABELS);
const KEY_BY_NORMALIZED = new Map(KEYS.map((key) => [normalizeKey(key), key]));

/**
 * Ключ реестра по id поля: точное совпадение, иначе единственный
 * префиксный вариант (ageMax → ageMaxYears). Неоднозначно - null.
 */
export function resolveSpecKey(id: string): string | null {
  const suffix = normalizeKey(id.replace(/^pe-spec-/, ""));
  if (!suffix) return null;

  const exact = KEY_BY_NORMALIZED.get(suffix);
  if (exact) return exact;

  const matches = [...KEY_BY_NORMALIZED.entries()].filter(
    ([normalized]) => normalized.startsWith(suffix) || suffix.startsWith(normalized),
  );
  return matches.length === 1 ? matches[0][1] : null;
}

/** true, если поле надо показать. */
export function useSpecFieldVisible(id: string): boolean {
  const fields = useContext(VisibleSpecFieldsContext);
  if (fields === null) return true;

  const key = resolveSpecKey(id);
  return key === null ? true : fields.has(key);
}

/** true, если поле с таким значением надо показать: заполнено или пустые включены. */
export function useSpecFieldValueVisible(value: string): boolean {
  const showEmptyValues = useContext(ShowEmptyValuesContext);
  return showEmptyValues || value.trim().length > 0;
}

/** Принудительно показать пустые поля внутри (например, габариты и вес). */
export function ShowEmptyValuesAlways({ children }: { children: ReactNode }) {
  return (
    <ShowEmptyValuesContext.Provider value>
      {children}
    </ShowEmptyValuesContext.Provider>
  );
}
