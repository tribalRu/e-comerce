// Общая валидация для /api/spec-options и /api/spec-options/[id].
//
// Справочники — это пары (field, value); у зависимых полей дополнительно
// parentField/parentValue (например, hairType → hairLength). Пустые значения
// не храним, родитель без зависимого поля запрещён.

import {
  SPEC_OPTION_FIELDS,
  isSpecOptionField,
  type SpecOptionField,
} from "@/lib/spec-options";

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
