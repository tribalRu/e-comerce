import { z } from "zod";

/**
 * Детали элемента импорта (этап 9).
 *
 * В JSON-колонке ImportItem.details хранится разбор результата стадий
 * обогащения: откуда взялись фотографии (youloveit / mattel / исходный URL),
 * откуда описание (площадка-источник) и каким провайдером выполнен перевод.
 * Админка показывает это в деталях импорта — источник данных виден сразу.
 */

/** Источник фотографий товара */
export const PHOTO_SOURCES = ["original", "youloveit", "mattel"] as const;
export type PhotoSource = (typeof PHOTO_SOURCES)[number];

export const itemDetailsSchema = z.object({
  /** Откуда взялись фото товара */
  photoSource: z.enum(PHOTO_SOURCES),
  /** Площадка-источник описания и характеристик */
  descriptionSource: z.string().min(1).max(40),
  /** Провайдер перевода (null — перевод не выполнялся) */
  translationProvider: z.string().min(1).max(60).nullable(),
  /** Сколько значений характеристик помечено «[ПРОВЕРИТЬ]» */
  translationWarnings: z.number().int().min(0).max(50),
  /** Оригинальное название из источника (EN) — для учёта, витрина не показывает */
  originalName: z.string().min(1).max(200).optional(),
});

export type ItemDetails = z.infer<typeof itemDetailsSchema>;

/**
 * Разбор JSON-деталей элемента.
 *
 * Битые или неизвестные данные не ломают ответ API: возвращается null.
 */
export function parseItemDetails(raw: string | null | undefined): ItemDetails | null {
  if (!raw) return null;

  try {
    const parsed = itemDetailsSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
