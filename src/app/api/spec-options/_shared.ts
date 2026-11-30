// Общая валидация для /api/spec-options и /api/spec-options/[id].
//
// Справочники — это пары (field, value); у зависимых полей дополнительно
// parentField/parentValue (например, hairType → hairLength). Пустые значения
// не храним, родитель без зависимого поля запрещён.

import { z } from "zod";
import {
  SPEC_OPTION_FIELDS,
  isSpecOptionField,
  type SpecOptionField,
} from "@/lib/spec-options";
import { ImporterUnavailableError, importerRequest } from "@/lib/importer-client";

export type ValidatedOption = {
  field: SpecOptionField;
  value: string;
  parentField: string;
  parentValue: string;
};

type Result =
  | { ok: true; option: ValidatedOption }
  | { ok: false; error: string };

/** trim + проверка длины; пустое значение недопустимо */
export function validateOptionValue(
  value: unknown,
  maxLength: number,
  label: string
): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof value !== "string") {
    return { ok: false, error: `${label}: значение должно быть строкой` };
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return { ok: false, error: `${label}: значение не может быть пустым` };
  }
  if (trimmed.length > maxLength) {
    return { ok: false, error: `${label}: не длиннее ${maxLength} символов` };
  }
  return { ok: true, value: trimmed };
}

/** Полная проверка пары field/value (+ родитель) из тела запроса */
export function validateOptionInput(body: Record<string, unknown>): Result {
  if (!isSpecOptionField(body.field)) {
    return { ok: false, error: "Неизвестное поле характеристики" };
  }
  const field = body.field;
  const meta = SPEC_OPTION_FIELDS[field];

  const value = validateOptionValue(body.value, meta.maxLength, meta.label);
  if (!value.ok) return value;

  const expectedParent = meta.parentField ?? "";

  // Поле без зависимости: родитель не нужен и не принимается
  if (!expectedParent) {
    if (body.parentField !== undefined && body.parentField !== "") {
      return { ok: false, error: `Поле «${meta.label}» не зависит от другого поля` };
    }
    if (body.parentValue !== undefined && body.parentValue !== "") {
      return { ok: false, error: `Поле «${meta.label}» не зависит от другого поля` };
    }
    return {
      ok: true,
      option: { field, value: value.value, parentField: "", parentValue: "" },
    };
  }

  // Зависимое поле: parentField всегда фиксирован, родитель может быть пустым
  // (общий вариант, пока родитель не выбран)
  if (
    body.parentField !== undefined &&
    body.parentField !== "" &&
    body.parentField !== expectedParent
  ) {
    return { ok: false, error: `Поле «${meta.label}» зависит только от «${expectedParent}»` };
  }

  let parentValue = "";
  if (body.parentValue !== undefined && body.parentValue !== null && body.parentValue !== "") {
    const parentMeta = SPEC_OPTION_FIELDS[expectedParent];
    const parsedParent = validateOptionValue(
      body.parentValue,
      parentMeta.maxLength,
      `${parentMeta.label} (родительское значение)`
    );
    if (!parsedParent.ok) return parsedParent;
    parentValue = parsedParent.value;
  }

  return {
    ok: true,
    option: {
      field,
      value: value.value,
      parentField: expectedParent,
      parentValue,
    },
  };
}

/** Найти существующую пару, чтобы не плодить дубликаты (без учёта регистра) */
export async function findDuplicate(
  db: import("@prisma/client").PrismaClient,
  option: ValidatedOption,
  excludeId?: number
) {
  const rows = await db.specOption.findMany({
    where: {
      field: option.field,
      parentField: option.parentField,
      parentValue: option.parentValue,
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: { id: true, value: true },
  });
  const needle = option.value.toLocaleLowerCase("ru");
  return rows.find((row) => row.value.toLocaleLowerCase("ru") === needle) ?? null;
}

// ---------- ручные алиасы importer'а (БД importer'а) ----------

/** Ответ importer'а со списком ручных алиасов. */
const aliasListSchema = z.object({
  items: z.array(z.object({ field: z.string(), ruValue: z.string() })),
});

export interface SpecOptionRef {
  field: string;
  value: string;
}

export interface AliasReference {
  /** Сколько алиасов ссылается на указанные значения */
  aliasCount: number;
  /** Значения, на которые ссылаются алиасы (для сообщения об ошибке) */
  usedValues: string[];
}

/**
 * Проверяет, ссылаются ли ручные алиасы importer'а на указанные значения
 * справочника. Алиас всегда указывает на существующее значение, поэтому
 * удаление или переименование такого значения блокируется.
 *
 * importer недоступен или ответил неожиданным форматом — бросает
 * ImporterUnavailableError: операцию блокируем, чтобы не оставить сироту.
 */
export async function checkAliasReferences(
  refs: SpecOptionRef[],
): Promise<AliasReference> {
  if (refs.length === 0) return { aliasCount: 0, usedValues: [] };

  let body: unknown;
  try {
    const response = await importerRequest("GET", "/api/spec-aliases");
    body = response.body;
  } catch (error) {
    throw new ImporterUnavailableError(
      "Не удалось проверить алиасы: сервис импорта недоступен",
      { cause: error },
    );
  }

  const parsed = aliasListSchema.safeParse(body);
  if (!parsed.success) {
    throw new ImporterUnavailableError(
      "Не удалось проверить алиасы: неожиданный ответ сервиса импорта",
    );
  }

  const wanted = new Map(refs.map((ref) => [`${ref.field}\0${ref.value}`, ref.value]));
  const usedValues: string[] = [];
  let aliasCount = 0;

  for (const alias of parsed.data.items) {
    const value = wanted.get(`${alias.field}\0${alias.ruValue}`);
    if (value === undefined) continue;
    aliasCount += 1;
    if (!usedValues.includes(value)) usedValues.push(value);
  }

  return { aliasCount, usedValues };
}

/** Текст 409: какие значения заняты алиасами. */
export function aliasConflictMessage(reference: AliasReference): string {
  const values = reference.usedValues.map((value) => `«${value}»`).join(", ");
  const subject =
    reference.usedValues.length === 1 ? "Значение" : "Значения";
  return `${subject} ${values} ${
    reference.usedValues.length === 1 ? "используется" : "используются"
  } в ${reference.aliasCount} алиасах — удалите их во вкладке «Словарь»`;
}
