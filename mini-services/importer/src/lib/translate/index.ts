import { createHash } from "node:crypto";
import { db } from "../db";
import { env } from "../env";
import { logger } from "../logger";
import { resolveBrand } from "../brands";
import {
  loadSpecAliases,
  loadSpecDictionary,
  mapSpecs,
  normalizeSpecValue,
  type SpecAliasRow,
} from "../spec-map";
import { getSpecOptions, type SpecOptionRow } from "../siteApi";
import {
  ProviderNotConfiguredError,
  ScraperError,
} from "../scrapers/base";
import {
  collectProtectedPhrases,
  protectCodes,
  protectText,
  validateTranslation,
  TEMPLATE_VERSION,
} from "./template";
import { translationChain } from "./providers";

/**
 * Оркестратор перевода товара (этап 9).
 *
 * Порядок:
 *  1. словарный маппинг EN-спецификаций без LLM (spec-map) — экономия вызовов;
 *  2. один LLM-вызов: имя + описание + непокрытые значения, с плейсхолдерами
 *     для брендов/кодов и RU-словарём значений;
 *  3. пост-валидация (плейсхолдеры восстановлены, кириллица, лимиты);
 *  4. кэш в БД importer — повтор не тратит токены.
 *
 * Ни один провайдер не настроен (или SCRAPER_MODE=stub) → null: элемент
 * остаётся с EN-данными, это мягкая стадия пайплайна.
 */

/** Маркер значения, которого нет в справочнике характеристик. */
export const REVIEW_MARKER = "[ПРОВЕРИТЬ]";

/** Лимит длины значения по умолчанию (как на сайте, src/lib/spec-options.ts). */
const DEFAULT_MAX_LENGTH = 80;

/** Лимиты полей — совпадают с лимитами сайта (src/lib/spec-options.ts). */
const MAX_LENGTHS: Record<string, number> = {
  dollType: 80, productLine: 80, license: 80, character: 80, characterGroup: 80,
  theme: 60, material: 80, hairColor: 60, hairLength: 60, hairType: 60, eyeColor: 60,
  skinTone: 60, ageGroups: 40, articulation: 120, batteryType: 60, countryOfOrigin: 60,
  series: 80, activity: 80, occasion: 60, packaging: 120, warranty: 120,
};

/** Поля, которые сайт принимает только списками (SPECS_LIST_LIMITS сайта). */
const LIST_FIELDS = new Set(["theme", "ageGroups", "occasion", "highlights"]);

export interface TranslateInput {
  name: string;
  description?: string | null;
  brand?: string | null;
  /** Сырые EN-характеристики (как вернул адаптер) */
  specs?: Record<string, unknown> | null;
}

export interface TranslatedProduct {
  nameRu: string;
  descriptionRu: string;
  /** RU-имя бренда из реестра; null — бренд неизвестен, заполнит админ */
  brandRu: string | null;
  /** Характеристики: RU-значения из словаря (+ LLM), готовые для Product.specs */
  specs: Record<string, unknown>;
  /** Значения, которые модель предложила вне словаря — на проверку админу */
  warnings: string[];
  provider: string;
}

export async function translateProduct(
  input: TranslateInput,
  options: { dictionary?: SpecOptionRow[] | null } = {},
): Promise<TranslatedProduct | null> {
  if (env.SCRAPER_MODE === "stub") return null;

  const resolved = resolveBrand(input.brand);

  // shortcut: справочник берётся свежим на каждый товар (до 3 попыток по 5 с),
  // при большом потоке — кэш с TTL.
  const dictionary =
    options.dictionary !== undefined ? options.dictionary : await fetchSpecDictionary();
  // Ручные алиасы EN→RU из БД importer'а: приоритет над встроенными.
  const aliases = await fetchSpecAliases();

  // Словарь и алиасы грузим без await между загрузкой и маппингом: при
  // параллельных задачах один товар не должен сопоставляться по глобальному
  // состоянию другого.
  loadSpecDictionary(dictionary ?? []);
  loadSpecAliases(aliases);

  const { mapped, unmatched } = mapSpecs(input.specs ?? {});

  const cacheKey = translationHash(
    input,
    dictionaryFingerprint(dictionary),
    aliasFingerprint(aliases),
  );
  const cached = await readCache(cacheKey);
  if (cached) {
    logger.debug({ hash: cacheKey.slice(0, 12) }, "Перевод взят из кэша");
    return { ...cached, brandRu: cached.brandRu ?? resolved.ru };
  }

  const chain = translationChain().filter((provider) => provider.isConfigured());
  if (chain.length === 0) {
    logger.info("Перевод пропущен: ни один провайдер не настроен");
    return null;
  }

  const needsLlm =
    unmatchedFieldsCount(unmatched) > 0 ||
    cyrillicNeeded(input.name);

  let output: TranslatedProduct;

  if (!needsLlm) {
    // Имя/описание уже на русском либо отсутствуют, словарь покрыл всё:
    // LLM не нужен — значения проходят ту же проверку по справочнику.
    const { specs, warnings } = validateSpecsOutput({}, mapped, dictionary);
    output = {
      nameRu: input.name,
      descriptionRu: input.description ?? "",
      brandRu: resolved.ru,
      specs,
      warnings,
      provider: "dictionary",
    };
  } else {
    const translated = await runLlm(input, resolved.ru, mapped, unmatched, dictionary, chain);
    // Ни один провайдер не настроен — мягкая стадия: карточка остаётся EN.
    if (translated === null) return null;
    output = translated;
  }

  output.brandRu = output.brandRu ?? resolved.ru;
  await writeCache(cacheKey, input, output);
  return output;
}

async function runLlm(
  input: TranslateInput,
  brandRu: string | null,
  mapped: Record<string, string>,
  unmatched: Record<string, string>,
  dictionary: SpecOptionRow[] | null,
  chain: ReturnType<typeof translationChain>,
): Promise<TranslatedProduct | null> {
  const system = buildSystemPrompt(brandRu, unmatched);
  const nameProtected = protectText(input.name, collectProtectedPhrases(input));
  const nameWithCodes = protectCodes(nameProtected.protected);
  const mapping = mergeMappings(nameProtected.mapping, nameWithCodes.mapping);

  const descriptionProtected =
    input.description && input.description.trim() !== ""
      ? protectText(input.description, collectProtectedPhrases(input))
      : null;
  const descriptionWithCodes =
    descriptionProtected !== null ? protectCodes(descriptionProtected.protected) : null;
  const descriptionMapping =
    descriptionWithCodes !== null
      ? mergeMappings(descriptionProtected!.mapping, descriptionWithCodes.mapping)
      : nameProtected.mapping;

  const user = buildUserPrompt({
    nameProtected: nameWithCodes.protected,
    descriptionProtected: descriptionWithCodes?.protected ?? null,
    mapped,
    unmatched,
  });

  const errors: string[] = [];
  let notConfigured = 0;
  // Бюджет времени на всю цепочку: остаток делится между провайдерами.
  const deadline = Date.now() + env.TRANSLATE_TOTAL_TIMEOUT_MS;
  for (const provider of chain) {
    if (Date.now() >= deadline) {
      errors.push(`${provider.name}: бюджет времени исчерпан`);
      logger.warn(
        { provider: provider.name },
        "Бюджет времени перевода исчерпан — цепочка остановлена",
      );
      break;
    }

    try {
      const raw = await provider.complete(system, user, { deadline });
      const parsed = parseModelJson(raw);
      const texts = validateTranslation(
        { protected: nameWithCodes.protected, mapping },
        descriptionWithCodes !== null
          ? { protected: descriptionWithCodes.protected, mapping: descriptionMapping }
          : null,
        parsed,
      );

      const { specs, warnings } = validateSpecsOutput(parsed, mapped, dictionary);
      return {
        nameRu: texts.nameRu,
        descriptionRu: texts.descriptionRu,
        brandRu: typeof parsed.brandRu === "string" && parsed.brandRu.trim() !== ""
          ? parsed.brandRu.trim().slice(0, 80)
          : null,
        specs,
        warnings,
        provider: provider.name,
      };
    } catch (error) {
      // Провайдер не настроен (нет SDK/конфига) — это не поломка: идём к
      // следующему провайдеру цепочки.
      if (error instanceof ProviderNotConfiguredError) {
        notConfigured += 1;
        logger.info(
          { provider: provider.name, reason: error.message },
          "Провайдер перевода не настроен — пропускаем",
        );
        continue;
      }

      const message = error instanceof Error ? error.message : "неизвестная ошибка";
      errors.push(`${provider.name}: ${message}`);
      logger.warn(
        { provider: provider.name, reason: message },
        "Провайдер перевода не ответил — следующий по цепочке",
      );
    }
  }

  // Реальных ошибок не было — значит настроить перевод нечего: мягкий пропуск.
  if (errors.length === 0) {
    logger.info(
      { providers: chain.length, notConfigured },
      "Перевод пропущен: ни один провайдер не настроен",
    );
    return null;
  }

  throw new ScraperError(`Ни один провайдер перевода не сработал (${errors.join("; ")})`);
}

// --- Промпт -----------------------------------------------------------------

function buildSystemPrompt(brandRu: string | null, unmatched: Record<string, string>): string {
  const rules = [
    "Ты переводчик карточек кукол для интернет-магазина. Отвечай ТОЛЬКО валидным JSON без markdown-обёрток.",
    "Схема ответа: {\"nameRu\": string, \"descriptionRu\": string, \"brandRu\": string|null, \"specs\": объект}.",
    "Фрагменты в скобках ⟦N⟧ — защищённые названия и коды: скопируй их без изменений.",
    "Названия брендов не переводи и не транслитерируй (brandRu — только если это русский вариант из справочника).",
    "Не выдумывай факты, которых нет в исходном тексте. Не добавляй маркетинговые фразы.",
    "Значения specs бери ТОЛЬКО из списка допустимых значений соответствующего поля; если подходящего нет — верни значение в кавычках с пометкой [ПРОВЕРИТЬ] и включи в warnings.",
    "Числа и единицы измерения не меняй; дюймы оставляй в поле dimensions.heightIn и т.п.",
    "nameRu — до 200 символов, descriptionRu — до 2000 символов, литературный торговый стиль.",
  ];
  if (brandRu) {
    rules.push(`Русское имя бренда для этого товара (из справочника): «${brandRu}».`);
  }
  if (Object.keys(unmatched).length > 0) {
    rules.push(
      `Непереведённые значения характеристик: ${JSON.stringify(unmatched)}. Переведи каждое в значение из словаря поля specs.`,
    );
  }
  return rules.join("\n");
}

function buildUserPrompt(input: {
  nameProtected: string;
  descriptionProtected: string | null;
  mapped: Record<string, string>;
  unmatched: Record<string, string>;
}): string {
  return JSON.stringify({
    name: input.nameProtected,
    description: input.descriptionProtected,
    specsMapped: input.mapped,
    specsToTranslate: Object.keys(input.unmatched).length > 0 ? input.unmatched : undefined,
  });
}

function parseModelJson(raw: string): Record<string, unknown> {
  const text = raw.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  const candidate = start >= 0 && end > start ? text.slice(start, end + 1) : text;

  try {
    const parsed: unknown = JSON.parse(candidate);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new Error("не объект");
    }
    return parsed as Record<string, unknown>;
  } catch (error) {
    throw new ScraperError(
      `Перевод: ответ модели не разобран как JSON (${error instanceof Error ? error.message : "ошибка"})`,
    );
  }
}

/**
 * Значения specs из ответа модели + словарный маппинг.
 *
 * Словарное значение приоритетно над ответом модели. Строковое значение
 * сверяется со справочником поля: есть — остаётся как есть, нет — помечается
 * «[ПРОВЕРИТЬ]» и попадает в warnings. Числовые/булевы поля переносятся как
 * есть. Справочник недоступен или пуст — проверка пропускается, значения
 * сохраняются без маркера.
 */
export function validateSpecsOutput(
  parsed: Record<string, unknown>,
  mapped: Record<string, string>,
  dictionary: SpecOptionRow[] | null,
): { specs: Record<string, unknown>; warnings: string[] } {
  const specs: Record<string, unknown> = {};
  const warnings: string[] = [];

  // Значения модели: строки (маркер модели снимается), числа и булевы.
  const modelValues = new Map<string, string | number | boolean>();
  const rawSpecs = parsed.specs;
  if (typeof rawSpecs === "object" && rawSpecs !== null && !Array.isArray(rawSpecs)) {
    for (const [field, rawValue] of Object.entries(rawSpecs as Record<string, unknown>)) {
      if (rawValue === null || rawValue === undefined || rawValue === "") continue;

      if (typeof rawValue === "number" || typeof rawValue === "boolean") {
        modelValues.set(field, rawValue);
        continue;
      }

      if (typeof rawValue !== "string") continue; // массивы и прочее — отбрасываются

      const clean = rawValue.trim().replace(REVIEW_MARKER, "").trim();
      if (clean === "") continue;
      modelValues.set(field, clean);
    }
  }

  // Слияние: словарное значение приоритетно над ответом модели.
  const values = new Map(modelValues);
  for (const [field, value] of Object.entries(mapped)) {
    const model = modelValues.get(field);
    if (model !== undefined && model !== value) {
      logger.debug(
        { field, model, mapped: value },
        "Значение модели заменено словарным",
      );
    }
    values.set(field, value);
  }

  // Справочник недоступен или пуст — проверку пропускаем (значения без маркера).
  const known =
    dictionary === null || dictionary.length === 0 ? null : dictionaryValues(dictionary);
  if (known === null) {
    logger.debug("Проверка характеристик по справочнику пропущена: справочник недоступен или пуст");
  }

  for (const [field, value] of values) {
    // shortcut: мультиполя (theme, ageGroups, occasion, highlights) сайт
    // принимает только списками — строкой их не отправить; когда понадобится
    // полный перевод мультиполей — переводить их массивами отдельно.
    if (LIST_FIELDS.has(field)) continue;

    if (typeof value !== "string") {
      specs[field] = value;
      continue;
    }

    const limit = MAX_LENGTHS[field] ?? DEFAULT_MAX_LENGTH;
    const limited = value.slice(0, limit);

    if (known === null) {
      specs[field] = limited;
      continue;
    }

    // shortcut: сверка только по полю, без учёта parentField/parentValue,
    // при жалобах админа — сверять связку «поле + родитель».
    const inDictionary = known.get(field)?.has(normalizeSpecValue(limited)) === true;
    if (inDictionary) {
      specs[field] = limited;
      continue;
    }

    const base = limited.slice(0, Math.max(0, limit - REVIEW_MARKER.length - 1));
    specs[field] = `${base} ${REVIEW_MARKER}`;
    warnings.push(`${field}: «${limited}» — нет в справочнике, проверьте`);
  }

  return { specs, warnings };
}

/** Индекс справочника: поле → нормализованные значения этого поля. */
function dictionaryValues(rows: SpecOptionRow[]): Map<string, Set<string>> {
  const index = new Map<string, Set<string>>();
  for (const row of rows) {
    const values = index.get(row.field) ?? new Set<string>();
    values.add(normalizeSpecValue(row.value));
    index.set(row.field, values);
  }
  return index;
}

// --- Кэш --------------------------------------------------------------------

function translationHash(input: TranslateInput, dictionary: string, aliases: string): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        v: TEMPLATE_VERSION,
        name: input.name.trim().toLowerCase(),
        description: (input.description ?? "").trim().toLowerCase(),
        brand: (input.brand ?? "").trim().toLowerCase(),
        specs: input.specs ?? {},
        dictionary,
        aliases,
      }),
    )
    .digest("hex");
}

/** Отпечаток справочника: правка значения → новый ключ кэша → новый перевод. */
function dictionaryFingerprint(rows: SpecOptionRow[] | null): string {
  if (rows === null) return "none";
  const parts = rows
    .map((row) => `${row.field}\0${row.value}\0${row.parentField}\0${row.parentValue}`)
    .sort();
  return createHash("sha256").update(parts.join("\n")).digest("hex").slice(0, 16);
}

/** Отпечаток ручных алиасов: новый или изменённый алиас → новый ключ кэша. */
function aliasFingerprint(rows: SpecAliasRow[]): string {
  const parts = rows.map((row) => `${row.field}\0${row.enValue}\0${row.ruValue}`).sort();
  return createHash("sha256").update(parts.join("\n")).digest("hex").slice(0, 16);
}

async function readCache(hash: string): Promise<TranslatedProduct | null> {
  try {
    const row = await db.translation.findUnique({ where: { hash } });
    if (!row) return null;
    const output = JSON.parse(row.output) as TranslatedProduct;
    return output;
  } catch {
    return null;
  }
}

async function writeCache(hash: string, input: TranslateInput, output: TranslatedProduct): Promise<void> {
  try {
    await db.translation.upsert({
      where: { hash },
      create: {
        hash,
        inputName: input.name,
        inputDescription: input.description ?? "",
        inputSpecs: JSON.stringify(input.specs ?? {}),
        output: JSON.stringify(output),
        provider: output.provider,
        templateVersion: TEMPLATE_VERSION,
      },
      update: {
        output: JSON.stringify(output),
        provider: output.provider,
      },
    });
  } catch (error) {
    logger.debug(
      { reason: error instanceof Error ? error.name : "unknown" },
      "Кэш перевода не сохранён",
    );
  }
}

// --- Утилиты ----------------------------------------------------------------

/** Справочник характеристик с сайта; недоступен — null (проверка пропускается). */
async function fetchSpecDictionary(): Promise<SpecOptionRow[] | null> {
  try {
    return await getSpecOptions();
  } catch (error) {
    logger.info(
      { reason: error instanceof Error ? error.message : "unknown" },
      "Словарь spec-options недоступен — характеристики без проверки по справочнику",
    );
    return null;
  }
}

/**
 * Ручные алиасы EN→RU из БД importer'а. Сбой чтения — мягкая стадия:
 * перевод идёт без алиасов, товар остаётся переведённым по словарю.
 */
async function fetchSpecAliases(): Promise<SpecAliasRow[]> {
  try {
    // shortcut: алиасы, отличающиеся только регистром/пунктуацией, не
    // отсекаются — побеждает более новый; при необходимости — UNIQUE по
    // нормализованному значению.
    return await db.specAlias.findMany({ orderBy: { id: "asc" } });
  } catch (error) {
    logger.warn(
      { reason: error instanceof Error ? error.message : "unknown" },
      "Ручные алиасы характеристик недоступны — перевод без них",
    );
    return [];
  }
}

function cyrillicNeeded(text: string): boolean {
  const letters = text.match(/\p{L}/gu) ?? [];
  if (letters.length === 0) return false;
  const cyrillic = letters.filter((letter) => /[\u0400-\u04FF]/.test(letter));
  return cyrillic.length / letters.length < 0.5;
}

function unmatchedFieldsCount(unmatched: Record<string, string>): number {
  return Object.keys(unmatched).length;
}

function mergeMappings(
  a: Map<string, string>,
  b: Map<string, string>,
): Map<string, string> {
  const merged = new Map(a);
  for (const [key, value] of b) {
    if (!merged.has(key)) merged.set(key, value);
  }
  return merged;
}

// ProviderNotConfiguredError реэкспортируется для читаемости импортов
export { ProviderNotConfiguredError };
