// Общая валидация полей товара для POST /api/products и PUT /api/products/[id].
// Не является route handler (файлы с префиксом "_" исключены из роутинга).

import { stat } from "fs/promises";
import path from "path";

// Конверсия единиц (имперские → метрические) из общего модуля типов магазина
import { inToCm, lbOzToKg } from "@/components/shop/types";
import { isPublicStorageUrl } from "@/lib/public-storage";
import { publicDir } from "@/lib/public-dir";
// Лимиты текста карточки — общие с формой админки и сбором источников
import {
  MAX_DESCRIPTION_LENGTH,
  MAX_NAME_LENGTH,
} from "@/lib/product-sources";

// Транслитерация кириллицы и slug — общий модуль (нужен и поисковому индексу)
export { slugifyName } from "@/lib/translit";

// Допустимые метки товара (контракт worklog.md: hit | new | sale | deal)
export const PRODUCT_BADGES = ["hit", "new", "sale", "deal"] as const;

/** Лимит фотографий в галерее товара (внутренний API импорта и сбор источников). */
export const MAX_IMAGES_PER_PRODUCT = 12;

// Регулярка пути фото (контракт: /images/products/<имя> или /images/uploads/<имя>)
const IMAGE_PATTERN = /^\/images\/(products|uploads)\/[A-Za-z0-9._-]+$/;

/**
 * Допустимый URL фотографии товара.
 *
 * Локальный путь (файл лежит в public/) либо абсолютный URL публичного
 * хранилища импортированных изображений (S3/MinIO/CDN) — см.
 * src/lib/public-storage.ts.
 */
export function isAllowedImageUrl(url: string): boolean {
  return IMAGE_PATTERN.test(url) || isPublicStorageUrl(url);
}

// slug из названия: см. slugifyName в @/lib/translit (реэкспорт выше)

// Проверяет, что фото товара доступно.
//
// Локальный путь (/images/...) — файл должен существовать в
// public/images/products или public/images/uploads (каталог определяется по
// префиксу url) и это именно файл. Абсолютный URL публичного хранилища
// отдаёт внешний nginx/CDN: локальной проверки для него нет.
export async function imageFileExists(image: string): Promise<boolean> {
  if (isPublicStorageUrl(image)) return true;

  try {
    const dir = image.startsWith("/images/uploads/") ? "uploads" : "products";
    const info = await stat(
      path.join(publicDir(), "images", dir, image.slice(`/images/${dir}/`.length))
    );
    return info.isFile();
  } catch {
    return false;
  }
}

// Распознанные поля товара — готовы для передачи в Prisma create/update.
// images — набор фотографий галереи (менеджер фотографий CMS): порядок массива
// задаёт sortOrder, ровно одна запись помечена isMain (при отсутствии — первая)
export type ProductInputData = {
  name?: string;
  brand?: string;
  brandOriginal?: string | null;
  /** EN-оригиналы для учёта (витрина их не показывает) */
  sourceName?: string | null;
  lineOriginal?: string | null;
  characterOriginal?: string | null;
  /** У позиции есть транспортная коробка (шиппер) */
  shipperAvailable?: boolean;
  prepaymentAmount?: number;
  /** Можно заказать при отсутствии на складе (заказ под поставку) */
  orderable?: boolean;
  /** Ликвидация: распродаётся до обнуления остатков */
  clearance?: boolean;
  /** Конец действия бейджа «Новинка» */
  newUntil?: Date | null;
  description?: string;
  price?: number;
  oldPrice?: number | null;
  image?: string;
  badge?: string | null;
  ageMin?: number;
  stock?: number;
  rating?: number;
  reviewsCount?: number;
  featured?: boolean;
  categoryId?: number;
  images?: { url: string; isMain: boolean; isHover: boolean }[];
  /** Доп фото для наведения (денормализовано из images.isHover) */
  hoverImage?: string;
  /** Коллекции товара (m:n). Полный набор, без дублей; существование id
   *  проверяет роут. PUT заменяет набор целиком, POST создаёт связи сразу */
  collectionIds?: number[];
  /** Характеристики карточки — готовая JSON-строка для Prisma
   *  (метрические поля пересчитаны из имперских на сервере) */
  specs?: string;
  /** Коды площадок (Amazon/Target/Walmart/Mattel/UPC) — JSON-строка для Prisma */
  sourceCodes?: string;
};

// Результат валидации: либо данные, либо текст ошибки (роут вернёт 400)
export type ParseResult =
  | { ok: true; data: ProductInputData }
  | { ok: false; error: string };

// Валидация тела запроса. partial=false (POST): name/description/price/image/categoryId
// обязательны. partial=true (PUT): валидируются только переданные поля, slug не меняется.
// currentPrice — текущая цена товара (в PUT нужна для проверки oldPrice против цены).
// draft=true (PUT черновика): цена может быть 0, описание — пустым, фотографий
// может не быть вовсе; name и categoryId при этом обязательны.
export function parseProductInput(
  body: unknown,
  options: { partial: boolean; currentPrice?: number; draft?: boolean }
): ParseResult {
  const draft = options.draft === true;
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, error: "Некорректное тело запроса" };
  }

  const raw = body as Record<string, unknown>;
  const data: ProductInputData = {};
  const has = (key: string) => raw[key] !== undefined;

  // name: обязательно в POST и в черновике; trim, 1..200 символов
  if (!options.partial || draft || has("name")) {
    if (typeof raw.name !== "string") {
      return { ok: false, error: "Название товара обязательно" };
    }
    const name = raw.name.trim();
    if (name.length === 0) {
      return { ok: false, error: "Название товара не может быть пустым" };
    }
    if (name.length > MAX_NAME_LENGTH) {
      return {
        ok: false,
        error: `Название товара не длиннее ${MAX_NAME_LENGTH} символов`,
      };
    }
    data.name = name;
  }

  // brand: опционально (дефолт "Zetashop" применяется при создании); trim, 1..80
  if (has("brand")) {
    if (typeof raw.brand !== "string") {
      return { ok: false, error: "Бренд должен быть строкой" };
    }
    const brand = raw.brand.trim();
    if (brand.length === 0) {
      return { ok: false, error: "Бренд не может быть пустым" };
    }
    if (brand.length > 80) {
      return { ok: false, error: "Бренд не длиннее 80 символов" };
    }
    data.brand = brand;
  }

  // brandOriginal: бренд в написании источника («Barbie»); пустая строка
  // означает «не задан» → null. Нужен расширенному поиску по вариантам написания
  if (has("brandOriginal")) {
    if (raw.brandOriginal !== null && typeof raw.brandOriginal !== "string") {
      return { ok: false, error: "Бренд (оригинал) должен быть строкой" };
    }
    const brandOriginal =
      typeof raw.brandOriginal === "string" ? raw.brandOriginal.trim() : "";
    if (brandOriginal.length > 80) {
      return { ok: false, error: "Бренд (оригинал) не длиннее 80 символов" };
    }
    data.brandOriginal = brandOriginal === "" ? null : brandOriginal;
  }

  // Оригинальное название из источника (EN) — учётное поле, правится вручную.
  if (has("sourceName")) {
    if (raw.sourceName !== null && typeof raw.sourceName !== "string") {
      return { ok: false, error: "Оригинальное название должно быть строкой" };
    }
    const sourceName = typeof raw.sourceName === "string" ? raw.sourceName.trim() : "";
    if (sourceName.length > 200) {
      return { ok: false, error: "Оригинальное название не длиннее 200 символов" };
    }
    data.sourceName = sourceName === "" ? null : sourceName;
  }

  // Оригиналы учёта: EN-линейка и персонаж. Как brandOriginal: trim, пусто → null.
  for (const key of ["lineOriginal", "characterOriginal"] as const) {
    if (!has(key)) continue;
    const value = raw[key];
    if (value !== null && typeof value !== "string") {
      return { ok: false, error: "Оригинал линейки/персонажа должен быть строкой" };
    }
    const trimmed = typeof value === "string" ? value.trim() : "";
    if (trimmed.length > 80) {
      return { ok: false, error: "Оригинал линейки/персонажа не длиннее 80 символов" };
    }
    data[key] = trimmed === "" ? null : trimmed;
  }

  // Шиппер: признак есть только у товара, дальше его читают корзина и заказ.
  if (has("shipperAvailable")) {
    if (typeof raw.shipperAvailable !== "boolean") {
      return { ok: false, error: "Признак шиппера должен быть true или false" };
    }
    data.shipperAvailable = raw.shipperAvailable;
  }

  // Предоплата за единицу: только варианты формы 0/1000/5000
  if (has("prepaymentAmount")) {
    if (
      typeof raw.prepaymentAmount !== "number" ||
      ![0, 1000, 5000].includes(raw.prepaymentAmount)
    ) {
      return { ok: false, error: "Предоплата: допустимо 0, 1000 или 5000 рублей" };
    }
    data.prepaymentAmount = raw.prepaymentAmount;
  }

  // Товар «под заказ»: остаток не ограничивает покупку.
  if (has("orderable")) {
    if (typeof raw.orderable !== "boolean") {
      return { ok: false, error: "Признак «под заказ» должен быть true или false" };
    }
    data.orderable = raw.orderable;
  }

  // Ликвидация: отдельный признак, независим от распродажи и остатка.
  if (has("clearance")) {
    if (typeof raw.clearance !== "boolean") {
      return { ok: false, error: "Признак ликвидации должен быть true или false" };
    }
    data.clearance = raw.clearance;
  }

  // description: обязательно в POST; в черновике допустимо пустое (товар
  // можно сохранить до публикации); trim, до 2000 символов
  if (!options.partial || has("description")) {
    if (typeof raw.description !== "string") {
      return { ok: false, error: "Описание товара обязательно" };
    }
    const description = raw.description.trim();
    if (description.length === 0 && !draft) {
      return { ok: false, error: "Описание товара не может быть пустым" };
    }
    if (description.length > MAX_DESCRIPTION_LENGTH) {
      return {
        ok: false,
        error: `Описание товара не длиннее ${MAX_DESCRIPTION_LENGTH} символов`,
      };
    }
    data.description = description;
  }

  // price: обязательно в POST; в черновике допустим 0
  if (!options.partial || has("price")) {
    if (
      typeof raw.price !== "number" ||
      !Number.isInteger(raw.price) ||
      raw.price < (draft ? 0 : 1) ||
      raw.price > 10_000_000
    ) {
      return {
        ok: false,
        error: draft
          ? "Цена должна быть целым числом от 0 до 10 000 000"
          : "Цена должна быть целым числом от 1 до 10 000 000",
      };
    }
    data.price = raw.price;
  }

  // oldPrice: null/отсутствует ИЛИ целое; при указании — строго больше цены
  // (в POST — новой, в PUT — новой при передаче, иначе текущей)
  if (has("oldPrice")) {
    if (raw.oldPrice === null) {
      data.oldPrice = null;
    } else {
      if (typeof raw.oldPrice !== "number" || !Number.isInteger(raw.oldPrice)) {
        return { ok: false, error: "Старая цена должна быть целым числом" };
      }
      const price = data.price ?? options.currentPrice;
      if (price !== undefined && raw.oldPrice <= price) {
        return { ok: false, error: "Старая цена должна быть больше текущей" };
      }
      data.oldPrice = raw.oldPrice;
    }
  }

  // categoryId: обязательно в POST и в черновике; целое ≥ 1
  // (существование проверяет роут)
  if (!options.partial || draft || has("categoryId")) {
    if (
      typeof raw.categoryId !== "number" ||
      !Number.isInteger(raw.categoryId) ||
      raw.categoryId < 1
    ) {
      return { ok: false, error: "Категория не найдена" };
    }
    data.categoryId = raw.categoryId;
  }

  // badge: null/отсутствует ИЛИ один из hit|new|sale|deal
  if (has("badge")) {
    if (raw.badge === null) {
      data.badge = null;
    } else if (
      typeof raw.badge !== "string" ||
      !(PRODUCT_BADGES as readonly string[]).includes(raw.badge)
    ) {
      return { ok: false, error: "Метка товара может быть hit, new, sale или deal" };
    } else {
      data.badge = raw.badge;
    }
  }

  // images: массив фотографий галереи (контракт Task 12) — 1..12 записей,
  // в черновике допускается пустой массив (товар без фото до публикации);
  // { url, isMain? }; порядок массива = порядок галереи (sortOrder);
  // url — строки без дублей по IMAGE_PATTERN (файл проверяет роут);
  // isMain — boolean, максимум у одной; если ни у одной — первой становится первая
  if (has("images")) {
    if (!Array.isArray(raw.images)) {
      return { ok: false, error: "Добавьте хотя бы одно фото товара" };
    }
    if (raw.images.length === 0 && !draft) {
      return { ok: false, error: "Добавьте хотя бы одно фото товара" };
    }
    if (raw.images.length > 12) {
      return { ok: false, error: "Не больше 12 фотографий" };
    }
    const images: { url: string; isMain: boolean; isHover: boolean }[] = [];
    const seenUrls = new Set<string>();
    let mainCount = 0;
    let hoverCount = 0;
    for (const item of raw.images) {
      if (typeof item !== "object" || item === null || Array.isArray(item)) {
        return { ok: false, error: "Некорректный список фотографий" };
      }
      const entry = item as Record<string, unknown>;
      if (typeof entry.url !== "string" || !isAllowedImageUrl(entry.url)) {
        return { ok: false, error: "Фото не найдено" };
      }
      if (seenUrls.has(entry.url)) {
        return { ok: false, error: "Фотографии не должны повторяться" };
      }
      seenUrls.add(entry.url);
      let isMain = false;
      if (entry.isMain !== undefined) {
        if (typeof entry.isMain !== "boolean") {
          return { ok: false, error: "Некорректный флаг главной фотографии" };
        }
        isMain = entry.isMain;
      }
      if (isMain) {
        mainCount += 1;
      }
      let isHover = false;
      if (entry.isHover !== undefined) {
        if (typeof entry.isHover !== "boolean") {
          return { ok: false, error: "Некорректный флаг доп фото" };
        }
        isHover = entry.isHover;
      }
      if (isHover) {
        hoverCount += 1;
      }
      images.push({ url: entry.url, isMain, isHover });
    }
    if (mainCount > 1) {
      return { ok: false, error: "Главная фотография может быть только одна" };
    }
    if (mainCount === 0 && images.length > 0) {
      // Главная не указана — главной становится первая фотография
      images[0].isMain = true;
    }
    data.images = images;
    // Денормализация для плитки: URL доп фото (как image у главного).
    data.hoverImage = images.find((image) => image.isHover)?.url ?? "";
  }

  // image: обязательно в POST, если не передан images (тогда image игнорируется
  // и выводится из набора); путь вида /images/<products|uploads>/<файл> или
  // абсолютный URL публичного хранилища (файл проверяет роут)
  if (!options.partial || has("image")) {
    if (data.images === undefined) {
      if (typeof raw.image !== "string" || !isAllowedImageUrl(raw.image)) {
        return { ok: false, error: "Фото не найдено" };
      }
      data.image = raw.image;
    }
  }

  // stock: целое 0..100 000 (дефолт 25 применяется при создании)
  if (has("stock")) {
    if (
      typeof raw.stock !== "number" ||
      !Number.isInteger(raw.stock) ||
      raw.stock < 0 ||
      raw.stock > 100_000
    ) {
      return { ok: false, error: "Остаток должен быть целым числом от 0 до 100 000" };
    }
    data.stock = raw.stock;
  }

  // ageMin: целое 0..18 (дефолт 3 применяется при создании)
  if (has("ageMin")) {
    if (
      typeof raw.ageMin !== "number" ||
      !Number.isInteger(raw.ageMin) ||
      raw.ageMin < 0 ||
      raw.ageMin > 18
    ) {
      return { ok: false, error: "Минимальный возраст должен быть целым числом от 0 до 18" };
    }
    data.ageMin = raw.ageMin;
  }

  // rating: число 0..5, округление до 1 знака (при создании без поля — 0:
  // будет рассчитываться автоматически из реальных отзывов покупателей)
  if (has("rating")) {
    if (
      typeof raw.rating !== "number" ||
      !Number.isFinite(raw.rating) ||
      raw.rating < 0 ||
      raw.rating > 5
    ) {
      return { ok: false, error: "Рейтинг должен быть числом от 0 до 5" };
    }
    data.rating = Math.round(raw.rating * 10) / 10;
  }

  // reviewsCount: целое 0..1 000 000 (дефолт 0 при создании — из реальных
  // отзывов; вручную из админки не редактируется)
  if (has("reviewsCount")) {
    if (
      typeof raw.reviewsCount !== "number" ||
      !Number.isInteger(raw.reviewsCount) ||
      raw.reviewsCount < 0 ||
      raw.reviewsCount > 1_000_000
    ) {
      return { ok: false, error: "Число отзывов должно быть целым числом от 0 до 1 000 000" };
    }
    data.reviewsCount = raw.reviewsCount;
  }

  // featured: boolean (дефолт false применяется при создании)
  if (has("featured")) {
    if (typeof raw.featured !== "boolean") {
      return { ok: false, error: "Поле featured должно быть true или false" };
    }
    data.featured = raw.featured;
  }

  // collectionIds: массив id коллекций (m:n, полный набор без дублей);
  // существование коллекций проверяет роут
  if (has("collectionIds")) {
    if (!Array.isArray(raw.collectionIds)) {
      return { ok: false, error: "Поле collectionIds должно быть массивом id коллекций" };
    }
    if (raw.collectionIds.some((id) => typeof id !== "number" || !Number.isInteger(id) || id < 1)) {
      return { ok: false, error: "collectionIds — целые положительные числа" };
    }
    const seenIds = new Set<number>();
    for (const id of raw.collectionIds) {
      if (seenIds.has(id)) {
        return { ok: false, error: "Коллекции не должны повторяться" };
      }
      seenIds.add(id);
    }
    data.collectionIds = raw.collectionIds as number[];
  }

  // specs: характеристики карточки — объект; передаётся целиком и заменяется
  // полностью (как images). null — очистить. Метрические значения габаритов/веса
  // пересчитываются из имперских на сервере, чтобы хранилище было каноничным
  if (has("specs")) {
    const parsedSpecs = parseSpecsInput(raw.specs);
    if (!parsedSpecs.ok) {
      return { ok: false, error: parsedSpecs.error };
    }
    data.specs = parsedSpecs.json;
  }

  // sourceCodes: коды площадок под плагин авторазнесения — объект или null
  if (has("sourceCodes")) {
    const parsedCodes = parseSourceCodesInput(raw.sourceCodes);
    if (!parsedCodes.ok) {
      return { ok: false, error: parsedCodes.error };
    }
    data.sourceCodes = parsedCodes.json;
  }

  return { ok: true, data };
}

// ---------- specs: характеристики карточки ----------

// Ограничения строковых полей specs: ключ → максимум символов
const SPECS_STRING_LIMITS: Record<string, number> = {
  dollType: 80,
  productLine: 80,
  license: 80,
  character: 80,
  characterGroup: 80,
  material: 80,
  hairColor: 60,
  hairLength: 60,
  hairType: 60,
  hairMaterial: 60,
  eyelashes: 80,
  sculpt: 80,
  bodyType: 120,
  fashion: 300,
  accessories: 300,
  eyeColor: 60,
  skinTone: 60,
  articulation: 120,
  batteryType: 60,
  countryOfOrigin: 60,
  series: 80,
  activity: 80,
  packaging: 120,
  warranty: 120,
};

// Списковые поля specs: ключ → [максимум элементов, максимум символов на элемент]
const SPECS_LIST_LIMITS: Record<string, [number, number]> = {
  theme: [10, 60],
  ageGroups: [6, 40],
  occasion: [8, 60],
  highlights: [12, 300],
};

// Tri-state булевы поля specs (null = не указано)
const SPECS_BOOL_FIELDS = ["chokingHazard", "batteriesRequired", "collectible"] as const;

// Числовые поля specs: ключ → [минимум, максимум, целое?]
// (вес обрабатывается отдельно — из фунтов/унций пересчитываются килограммы)
const SPECS_NUMBER_LIMITS: Record<string, [number, number, boolean]> = {
  ageMaxYears: [0, 21, true],
  pieces: [0, 100_000, true],
  editionSize: [0, 1_000_000, true],
  releaseYear: [1900, 2100, true],
};

// Габариты: ось → [макс. дюймов, макс. сантиметров]
const SPECS_DIMENSION_AXES: Record<string, [number, number]> = {
  height: [500, 1270],
  width: [500, 1270],
  depth: [500, 1270],
};

type SpecsJsonResult = { ok: true; json: string } | { ok: false; error: string };

// Валидация объекта характеристик из тела запроса. Пустые значения пропускаются
// (в JSON попадают только заполненные поля). Возвращает готовую JSON-строку
// или текст ошибки (роут вернёт 400). Экспортируется для внутреннего API
// импорта (drafts/scrape-data) — тот же код валидации, что и в админском PUT
export function parseSpecsInput(value: unknown): SpecsJsonResult {
  // null — очистить характеристики
  if (value === null) {
    return { ok: true, json: "" };
  }
  if (typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, error: "Некорректный формат характеристик" };
  }
  const raw = value as Record<string, unknown>;
  const specs: Record<string, unknown> = {};

  // Строковые поля: trim, ограничение длины, пустые не сохраняем
  for (const [key, limit] of Object.entries(SPECS_STRING_LIMITS)) {
    const item = raw[key];
    if (item === undefined || item === null) continue;
    if (typeof item !== "string") {
      return { ok: false, error: `Поле «${key}» характеристик должно быть строкой` };
    }
    const trimmed = item.trim();
    if (trimmed.length > limit) {
      return { ok: false, error: `Поле «${key}» характеристик — не длиннее ${limit} символов` };
    }
    if (trimmed) specs[key] = trimmed;
  }

  // Списковые поля: массивы строк без пустых
  for (const [key, [maxItems, itemLimit]] of Object.entries(SPECS_LIST_LIMITS)) {
    const item = raw[key];
    if (item === undefined || item === null) continue;
    if (!Array.isArray(item)) {
      return { ok: false, error: `Поле «${key}» характеристик должно быть списком значений` };
    }
    if (item.length > maxItems) {
      return { ok: false, error: `Поле «${key}» характеристик — не больше ${maxItems} значений` };
    }
    const list: string[] = [];
    for (const element of item) {
      if (typeof element !== "string") {
        return { ok: false, error: `Поле «${key}» характеристик должно содержать строки` };
      }
      const trimmed = element.trim();
      if (trimmed.length > itemLimit) {
        return {
          ok: false,
          error: `Значения поля «${key}» характеристик — не длиннее ${itemLimit} символов`,
        };
      }
      if (trimmed) list.push(trimmed);
    }
    if (list.length > 0) specs[key] = list;
  }

  // Tri-state булевы поля: true/false/null
  for (const key of SPECS_BOOL_FIELDS) {
    const item = raw[key];
    if (item === undefined || item === null) continue;
    if (typeof item !== "boolean") {
      return { ok: false, error: `Поле «${key}» характеристик должно быть true или false` };
    }
    specs[key] = item;
  }

  // Числовые поля
  for (const [key, [min, max, isInteger]] of Object.entries(SPECS_NUMBER_LIMITS)) {
    const item = raw[key];
    if (item === undefined || item === null) continue;
    if (typeof item !== "number" || !Number.isFinite(item)) {
      return { ok: false, error: `Поле «${key}» характеристик должно быть числом` };
    }
    if (item < min || item > max) {
      return { ok: false, error: `Поле «${key}» характеристик — число от ${min} до ${max}` };
    }
    if (isInteger && !Number.isInteger(item)) {
      return { ok: false, error: `Поле «${key}» характеристик должно быть целым числом` };
    }
    specs[key] = Math.round(item * 100) / 100;
  }

  // Габариты: имперские поля каноничны — из них пересчитываются метрические;
  // если имперские не переданы, метрические сохраняются как есть
  const rawDimensions = raw.dimensions;
  if (rawDimensions !== undefined && rawDimensions !== null) {
    if (typeof rawDimensions !== "object" || Array.isArray(rawDimensions)) {
      return { ok: false, error: "Некорректный формат габаритов" };
    }
    const dims = rawDimensions as Record<string, unknown>;
    const dimensions: Record<string, number> = {};
    for (const [axis, [maxIn, maxCm]] of Object.entries(SPECS_DIMENSION_AXES)) {
      const inches = dims[`${axis}In`];
      const centimeters = dims[`${axis}Cm`];
      if (inches !== undefined && inches !== null) {
        if (typeof inches !== "number" || !Number.isFinite(inches) || inches < 0 || inches > maxIn) {
          return { ok: false, error: `Габариты (${axis}In) — число от 0 до ${maxIn} дюймов` };
        }
        dimensions[`${axis}In`] = Math.round(inches * 100) / 100;
        dimensions[`${axis}Cm`] = inToCm(inches);
        continue;
      }
      if (centimeters !== undefined && centimeters !== null) {
        if (
          typeof centimeters !== "number" ||
          !Number.isFinite(centimeters) ||
          centimeters < 0 ||
          centimeters > maxCm
        ) {
          return { ok: false, error: `Габариты (${axis}Cm) — число от 0 до ${maxCm} см` };
        }
        dimensions[`${axis}Cm`] = Math.round(centimeters * 100) / 100;
      }
    }
    if (Object.keys(dimensions).length > 0) {
      specs.dimensions = dimensions;
    }
  }

  // Вес: имперские поля (фунты + унции) каноничны — из них пересчитываются
  // килограммы; если имперский вес не передан, сохраняем переданные килограммы
  const weight: Record<string, unknown> = {
    weightLb: raw.weightLb,
    weightOz: raw.weightOz,
    weightKg: raw.weightKg,
  };
  const hasImperialWeight = weight.weightLb !== undefined && weight.weightLb !== null;
  const hasOunces = weight.weightOz !== undefined && weight.weightOz !== null;
  if (hasImperialWeight || hasOunces) {
    for (const [key, limit] of [
      ["weightLb", 300] as const,
      ["weightOz", 16] as const,
    ]) {
      const item = weight[key];
      if (item === undefined || item === null) continue;
      if (typeof item !== "number" || !Number.isFinite(item)) {
        return { ok: false, error: `Поле «${key}» характеристик должно быть числом` };
      }
      if (item < 0 || item > limit) {
        return { ok: false, error: `Поле «${key}» характеристик — число от 0 до ${limit}` };
      }
    }
    const lb = typeof weight.weightLb === "number" ? weight.weightLb : 0;
    const oz = typeof weight.weightOz === "number" ? weight.weightOz : 0;
    specs.weightKg = lbOzToKg(lb, oz);
    if (hasImperialWeight) specs.weightLb = Math.round(lb * 100) / 100;
    if (hasOunces) specs.weightOz = Math.round(oz * 100) / 100;
  } else if (weight.weightKg !== undefined && weight.weightKg !== null) {
    const kilograms = weight.weightKg;
    if (typeof kilograms !== "number" || !Number.isFinite(kilograms)) {
      return { ok: false, error: "Поле «weightKg» характеристик должно быть числом" };
    }
    if (kilograms < 0 || kilograms > 150) {
      return { ok: false, error: "Поле «weightKg» характеристик — число от 0 до 150" };
    }
    specs.weightKg = Math.round(kilograms * 100) / 100;
  }

  if (Object.keys(specs).length === 0) {
    return { ok: true, json: "" };
  }
  return { ok: true, json: JSON.stringify(specs) };
}

// ---------- sourceCodes: коды площадок (только админка, витрина не читает) ----------

type SourceCodesJsonResult = SpecsJsonResult;

// Валидация кодов площадок: непустые строки с ограничением длины; UPC — цифры.
// Экспортируется для внутреннего API импорта (drafts/scrape-data)
export function parseSourceCodesInput(value: unknown): SourceCodesJsonResult {
  if (value === null) {
    return { ok: true, json: "" };
  }
  if (typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, error: "Некорректный формат кодов площадок" };
  }
  const raw = value as Record<string, unknown>;
  const codes: Record<string, string> = {};

  for (const key of ["amazon", "target", "walmart", "mattel", "sku"]) {
    const item = raw[key];
    if (item === undefined || item === null) continue;
    if (typeof item !== "string") {
      return { ok: false, error: `Код площадки «${key}» должен быть строкой` };
    }
    const trimmed = item.trim();
    if (trimmed.length > 32) {
      return { ok: false, error: `Код площадки «${key}» — не длиннее 32 символов` };
    }
    if (trimmed && !/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(trimmed)) {
      return {
        ok: false,
        error: `Код площадки «${key}» — только латиница, цифры и дефис`,
      };
    }
    if (trimmed) codes[key] = trimmed;
  }

  const upc = raw.upc;
  if (upc !== undefined && upc !== null) {
    if (typeof upc !== "string") {
      return { ok: false, error: "Код UPC должен быть строкой" };
    }
    const trimmed = upc.trim();
    if (trimmed && !/^\d{8,14}$/.test(trimmed)) {
      return { ok: false, error: "Код UPC/EAN — от 8 до 14 цифр" };
    }
    if (trimmed) codes.upc = trimmed;
  }

  if (Object.keys(codes).length === 0) {
    return { ok: true, json: "" };
  }
  return { ok: true, json: JSON.stringify(codes) };
}
