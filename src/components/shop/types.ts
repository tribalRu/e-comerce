// Общие типы магазина «КуклаМаркет» (форматы соответствуют API из worklog.md)

import type { ProductSourceInfo } from "@/lib/product-sources";

export interface CategoryInfo {
  id: number;
  slug: string;
  name: string;
  /** Картинка плитки: /images/uploads/<файл> или "" (заглушка по slug) */
  image?: string;
  /** Показывать плитку на главной (в каталоге/фильтрах категория всегда доступна) */
  showOnHome?: boolean;
}

export interface CategoryWithCount extends CategoryInfo {
  sort: number;
  count: number;
}

/** Коллекция из ответов /api/categories-подобных контрактов и товара */
export interface CollectionInfo {
  id: number;
  slug: string;
  name: string;
}

/** Коллекция со счётчиком товаров: список /api/collections (админка и фильтры) */
export interface CollectionWithCount extends CollectionInfo {
  sort: number;
  /** Сколько товаров входят в коллекцию (товар может быть в нескольких) */
  count: number;
}

export interface ProductImageInfo {
  url: string;
  isMain: boolean;
  /** Доп фото: показывается при наведении на плитку */
  isHover?: boolean;
}

export interface Product {
  id: number;
  slug: string;
  name: string;
  description: string;
  price: number;
  oldPrice: number | null;
  image: string;
  /** Фотографии галереи (порядок = sortOrder, главная — isMain).
   *  Присутствует в GET /api/products/[id] и ответах POST/PUT; в списке — нет. */
  images?: ProductImageInfo[];
  rating: number;
  reviewsCount: number;
  badge: string | null;
  brand: string;
  ageMin: number;
  stock: number;
  featured: boolean;
  categoryId: number;
  category: CategoryInfo;
  /** Коллекции товара (m:n). Есть в списках /api/products и в GET /api/products/[id] */
  collections?: CollectionInfo[];
  /** Варианты источников товара (ссылки, имя/описание/фото каждого).
   *  Есть только в ответе GET /api/products/[id] админке — витрина их не видит */
  sources?: ProductSourceInfo[];
  /** Характеристики карточки (усреднённый набор Target/Walmart/Amazon).
   *  Витрина показывает только метрические единицы; коды площадок — не здесь */
  specs?: ProductSpecs | null;
  /** Коды площадок (ASIN, TCIN/DPCI и т.п.) под будущий плагин авторазнесения:
   *  есть в ответах API, но витрина их не отображает — читает только админка */
  sourceCodes?: SourceCodes | null;
  createdAt?: string;
  /** Статус товара: published — на витрине, draft — черновик импорта.
   *  Присутствует в ответах API; неизвестное значение не должно ломать UI */
  status?: string;
  /** Исходная страница товара (импорт); у созданных вручную — null */
  sourceUrl?: string | null;
  /** Площадка-источник (amazon, walmart, target, mattel, youloveit) */
  sourceSite?: string | null;
  /** Оригинальная цена в валюте источника (рубли заполняются вручную) */
  originalPrice?: number | null;
  /** Валюта originalPrice */
  originalCurrency?: string | null;
  /** Когда данные источника обновлялись в последний раз */
  lastScrapedAt?: string | null;
  /** Когда выполнен автоматический перевод (null — не переводился) */
  translatedAt?: string | null;
  /** Бренд в написании источника («Barbie»); brand — витринный (RU) */
  brandOriginal?: string | null;
  /** Название источника (EN), зафиксировано при импорте */
  sourceName?: string | null;
  /** Описание источника (EN), зафиксировано при импорте */
  sourceDescription?: string | null;
  /** EN-оригиналы для учёта (витрина не показывает): линейка, персонаж */
  lineOriginal?: string | null;
  characterOriginal?: string | null;
  /** У позиции есть транспортная коробка (шиппер) */
  shipperAvailable?: boolean;
  /** Предоплата за единицу, ₽: 0 - не требуется (1000/5000 для товаров под заказ) */
  prepaymentAmount?: number;
  /** Можно заказать при отсутствии на складе (заказ под поставку) */
  orderable?: boolean;
  /** Доп фото для наведения (денормализовано из images.isHover) */
  hoverImage?: string;
  /** Конец действия бейджа «Новинка» (ISO); истёк - бейдж не показывается */
  newUntil?: string | null;
  /** Ликвидация: распродаётся до обнуления остатков */
  clearance?: boolean;
}

/** Отзыв в админке (GET /api/admin/reviews): товар и автор развёрнуты */
export interface AdminReview {
  id: number;
  /** Дата публикации (ISO) */
  createdAt: string;
  rating: number;
  title: string;
  text: string;
  /** Пути прикреплённых фото (/images/uploads/reviews/<файл>) */
  photos: string[];
  author: string;
  product: { id: number; name: string; image: string };
  /** Сколько жалоб на отзыв */
  reportsCount: number;
}

/** Автор отзыва для фильтра (GET /api/admin/reviews/authors) */
export interface AdminReviewAuthor {
  id: string;
  name: string;
}

/** Страница отзывов админки: total - всего по текущим фильтрам */
export interface AdminReviewsPage {
  items: AdminReview[];
  total: number;
}

// ---------- Импорт (вкладка «Импорт» и блок импорта в форме товара) ----------

/** Тип импорта: первичное создание черновика или обновление существующего */
export type ImportKind = "import" | "refresh";

/** Статус импорта; строка-union с запасным значением для неизвестных статусов */
export type ImportStatus =
  | "pending"
  | "processing"
  | "completed"
  | "partial"
  | "failed";

/** Статус отдельного элемента импорта */
export type ImportItemStatus =
  | "pending"
  | "processing"
  | "created"
  | "skipped"
  | "updated"
  | "failed";

/** Строка списка `GET /api/importer/imports` */
export interface ImportSummary {
  id: number;
  kind: string;
  status: string;
  totalItems: number;
  createdAt: string;
  updatedAt: string;
  /** Счётчики элементов по статусам (все ключи присутствуют) */
  counts: Record<string, number>;
}

/** Детали обогащения элемента импорта (этап 9): источники и переводчик */
export interface ImportItemDetails {
  /** Откуда взялись фото товара */
  photoSource: "original" | "youloveit" | "mattel";
  /** Площадка-источник описания и характеристик */
  descriptionSource: string;
  /** Провайдер перевода (null — перевод не выполнялся) */
  translationProvider: string | null;
  /** Сколько значений характеристик помечено «[ПРОВЕРИТЬ]» */
  translationWarnings: number;
  /** Оригинальное название из источника (EN) — для учёта */
  originalName?: string;
}

/** Элемент импорта в деталях */
export interface ImportItem {
  id: number;
  url: string;
  source: string;
  status: string;
  productId: number | null;
  error?: string | null;
  /** Детали обогащения (источники фото/описания, провайдер перевода) */
  details?: ImportItemDetails | null;
}

/** Ответ `GET /api/importer/imports/[id]` */
export interface ImportDetails {
  id: number;
  status: string;
  kind: string;
  totalItems: number;
  createdAt: string;
  updatedAt: string;
  items: ImportItem[];
}

/** Ответ `POST /api/importer/imports` */
export interface CreateImportResponse {
  importId: number;
  status: string;
  kind: string;
  totalItems: number;
  items: ImportItem[];
}

// Характеристики карточки товара: усреднённый набор полей по скриншотам PDP
// Target / Walmart / Amazon. Хранится на Product как JSON-строка (SQLite);
// строки/массивы — витринные значения, булевы — tri-state (null = не указано).

/** Габариты упаковки/игрушки: имперские и метрические единицы рядом.
 *  Каноничный источник — имперские (сервер пересчитывает метрические из них) */
export interface ProductDimensions {
  heightIn: number | null;
  widthIn: number | null;
  depthIn: number | null;
  heightCm: number | null;
  widthCm: number | null;
  depthCm: number | null;
}

export interface ProductSpecs {
  /** Тип куклы (Fashion doll / Baby doll / Doll playset…) */
  dollType: string;
  /** Линейка производителя */
  productLine: string;
  /** Лицензия (Disney, Barbie…) */
  license: string;
  /** Персонаж */
  character: string;
  /** Группа персонажей */
  characterGroup: string;
  /** Тематика (несколько значений) */
  theme: string[];
  /** Материал */
  material: string;
  hairColor: string;
  /** Длина волос (независимое поле: по нему фильтруется тип волос) */
  hairLength: string;
  hairType: string;
  hairMaterial: string;
  eyeColor: string;
  skinTone: string;
  eyelashes: string;
  sculpt: string;
  bodyType: string;
  fashion: string;
  accessories: string;
  /** Верхняя граница возраста, лет (к «Возраст от N» из product.ageMin) */
  ageMaxYears: number | null;
  /** Возрастные группы (несколько значений) */
  ageGroups: string[];
  /** Предупреждение о мелких деталях ( choking hazard ) */
  chokingHazard: boolean | null;
  /** Количество предметов в наборе */
  pieces: number | null;
  /** Тираж (ограниченный выпуск) */
  editionSize: number | null;
  /** Артикуляция (описание подвижности) */
  articulation: string;
  /** Требуются ли батарейки */
  batteriesRequired: boolean | null;
  batteryType: string;
  /** Коллекционный экземпляр */
  collectible: boolean | null;
  /** Год выпуска (на упаковке/в описании источника) */
  releaseYear: number | null;
  /** Страна производства (значение из справочника SpecOption) */
  countryOfOrigin: string;
  /** Серия (например, «Dream Ella», свободное значение) */
  series: string;
  /** Вид деятельности (сюжет игры: салон, ветеринар…) */
  activity: string;
  /** Поводы для подарка (несколько значений) */
  occasion: string[];
  /** Упаковка (коробка с окном, try-me…) */
  packaging: string;
  /** Гарантия */
  warranty: string;
  /** «Особенности» для аккордеона «Детали» — вытесняют пресет HIGHLIGHTS */
  highlights: string[];
  dimensions: ProductDimensions;
  /** Вес: имперский (фунты + унции) и метрический (кг) */
  weightLb: number | null;
  weightOz: number | null;
  weightKg: number | null;
}

/** Пустой набор характеристик (все поля не указаны) */
export const EMPTY_PRODUCT_SPECS: ProductSpecs = {
  dollType: "",
  productLine: "",
  license: "",
  character: "",
  characterGroup: "",
  theme: [],
  material: "",
  hairColor: "",
  hairLength: "",
  hairType: "",
  hairMaterial: "",
  eyeColor: "",
  skinTone: "",
  eyelashes: "",
  sculpt: "",
  bodyType: "",
  fashion: "",
  accessories: "",
  ageMaxYears: null,
  ageGroups: [],
  chokingHazard: null,
  pieces: null,
  editionSize: null,
  articulation: "",
  batteriesRequired: null,
  batteryType: "",
  collectible: null,
  releaseYear: null,
  countryOfOrigin: "",
  series: "",
  activity: "",
  occasion: [],
  packaging: "",
  warranty: "",
  highlights: [],
  dimensions: {
    heightIn: null,
    widthIn: null,
    depthIn: null,
    heightCm: null,
    widthCm: null,
    depthCm: null,
  },
  weightLb: null,
  weightOz: null,
  weightKg: null,
};

/** Коды площадок под будущий плагин авторазнесения карточек.
 *  Хранится как JSON-строка на Product; витрина эти поля не рендерит */
export interface SourceCodes {
  /** ASIN (Amazon) */
  amazon: string;
  /** TCIN или DPCI (Target) */
  target: string;
  /** ID товара (Walmart) */
  walmart: string;
  /** Артикул производителя (Mattel) */
  mattel: string;
  /** Универсальный штрихкод UPC/EAN */
  upc: string;
  /** SKU производителя (например, Defa Lucy DL023A) */
  sku: string;
}

export const EMPTY_SOURCE_CODES: SourceCodes = {
  amazon: "",
  target: "",
  walmart: "",
  mattel: "",
  upc: "",
  sku: "",
};

/** Русские подписи характеристик для витрины и админки (единый словарь) */
export const SPEC_LABELS = {
  dollType: "Тип куклы",
  productLine: "Линейка",
  license: "Лицензия",
  character: "Персонаж",
  characterGroup: "Группа персонажей",
  theme: "Тематика",
  material: "Материал",
  hairColor: "Цвет волос",
  hairLength: "Длина волос",
  hairType: "Тип волос",
  hairMaterial: "Материал волос",
  eyeColor: "Цвет глаз",
  skinTone: "Тон кожи",
  eyelashes: "Ресницы",
  sculpt: "Скульпт",
  bodyType: "Тип тела",
  fashion: "Аутфит",
  accessories: "Аксессуары",
  ageGroups: "Возрастные группы",
  chokingHazard: "Мелкие детали",
  pieces: "Предметов в наборе",
  editionSize: "Тираж",
  articulation: "Артикуляция",
  batteriesRequired: "Батарейки",
  batteryType: "Тип батареек",
  collectible: "Коллекционная кукла",
  releaseYear: "Год выпуска",
  countryOfOrigin: "Страна производства",
  series: "Серия",
  activity: "Сюжет игры",
  occasion: "Повод для подарка",
  packaging: "Упаковка",
  warranty: "Гарантия",
  highlights: "Особенности",
} as const;

// ---------- Конверсия единиц (имперские → метрические) ----------

const roundTo = (value: number, digits: number): number => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

/** Дюймы → сантиметры (1 знак после запятой) */
export function inToCm(inches: number): number {
  return roundTo(inches * 2.54, 1);
}

/** Сантиметры → дюймы (1 знак после запятой) */
export function cmToIn(cm: number): number {
  return roundTo(cm / 2.54, 1);
}

/** Фунты + унции → килограммы (2 знака) */
export function lbOzToKg(lb: number, oz: number): number {
  return roundTo((lb + oz / 16) * 0.453592, 2);
}

/** Килограммы → фунты и унции (по 1 знаку) */
export function kgToLbOz(kg: number): { lb: number; oz: number } {
  const totalOunces = kg / 0.453592 * 16;
  const lb = Math.floor(totalOunces / 16);
  const oz = roundTo(totalOunces - lb * 16, 1);
  // Унции 16.0 округлились в 16 — переносим в фунт
  if (oz >= 15.95) return { lb: lb + 1, oz: 0 };
  return { lb, oz };
}

// ---------- Нормализация (мягкий парсинг из хранилища/ответа API) ----------

/** Строка из JSON-поля: trim + ограничение длины; всё прочее → "" */
function specString(value: unknown, maxLength: number): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

/** Массив строк из JSON-поля: строки → trim, пустые выкидываются */
function specStringList(value: unknown, maxItems: number, itemLength: number): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim().slice(0, itemLength))
    .filter(Boolean)
    .slice(0, maxItems);
}

/** Число из JSON-поля: конечное число в диапазоне, иначе null */
function specNumber(value: unknown, min: number, max: number): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (value < min || value > max) return null;
  return Math.round(value * 100) / 100;
}

/** Tri-state boolean из JSON-поля: true/false, всё прочее → null */
function specBool(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

/**
 * Безопасно приводит JSON-строку (или уже распарсенный объект) к ProductSpecs.
 * Битые значения игнорируются — недостающие поля получают дефолт EMPTY_PRODUCT_SPECS.
 */
export function normalizeProductSpecs(value: unknown): ProductSpecs {
  let record: Record<string, unknown> | null = null;
  if (typeof value === "string" && value.trim() !== "") {
    try {
      const parsed: unknown = JSON.parse(value);
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        record = parsed as Record<string, unknown>;
      }
    } catch {
      record = null;
    }
  } else if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    record = value as Record<string, unknown>;
  }
  if (!record) return { ...EMPTY_PRODUCT_SPECS, dimensions: { ...EMPTY_PRODUCT_SPECS.dimensions } };

  const rawDimensions = record.dimensions;
  const dimensionsRecord =
    typeof rawDimensions === "object" && rawDimensions !== null && !Array.isArray(rawDimensions)
      ? (rawDimensions as Record<string, unknown>)
      : {};

  return {
    dollType: specString(record.dollType, 80),
    productLine: specString(record.productLine, 80),
    license: specString(record.license, 80),
    character: specString(record.character, 80),
    characterGroup: specString(record.characterGroup, 80),
    theme: specStringList(record.theme, 10, 60),
    material: specString(record.material, 80),
    hairColor: specString(record.hairColor, 60),
    hairLength: specString(record.hairLength, 60),
    hairType: specString(record.hairType, 60),
    hairMaterial: specString(record.hairMaterial, 60),
    eyeColor: specString(record.eyeColor, 60),
    skinTone: specString(record.skinTone, 60),
    eyelashes: specString(record.eyelashes, 80),
    sculpt: specString(record.sculpt, 80),
    bodyType: specString(record.bodyType, 120),
    fashion: specString(record.fashion, 300),
    accessories: specString(record.accessories, 300),
    ageMaxYears: specNumber(record.ageMaxYears, 0, 21),
    ageGroups: specStringList(record.ageGroups, 6, 40),
    chokingHazard: specBool(record.chokingHazard),
    pieces: specNumber(record.pieces, 0, 100_000) !== null ? Math.round(record.pieces as number) : null,
    editionSize: specNumber(record.editionSize, 0, 1_000_000) !== null ? Math.round(record.editionSize as number) : null,
    articulation: specString(record.articulation, 120),
    batteriesRequired: specBool(record.batteriesRequired),
    batteryType: specString(record.batteryType, 60),
    collectible: specBool(record.collectible),
    releaseYear: specNumber(record.releaseYear, 1900, 2100),
    countryOfOrigin: specString(record.countryOfOrigin, 60),
    series: specString(record.series, 80),
    activity: specString(record.activity, 80),
    occasion: specStringList(record.occasion, 8, 60),
    packaging: specString(record.packaging, 120),
    warranty: specString(record.warranty, 120),
    highlights: specStringList(record.highlights, 12, 300),
    dimensions: {
      heightIn: specNumber(dimensionsRecord.heightIn, 0, 500),
      widthIn: specNumber(dimensionsRecord.widthIn, 0, 500),
      depthIn: specNumber(dimensionsRecord.depthIn, 0, 500),
      heightCm: specNumber(dimensionsRecord.heightCm, 0, 1270),
      widthCm: specNumber(dimensionsRecord.widthCm, 0, 1270),
      depthCm: specNumber(dimensionsRecord.depthCm, 0, 1270),
    },
    weightLb: specNumber(record.weightLb, 0, 300),
    weightOz: specNumber(record.weightOz, 0, 16),
    weightKg: specNumber(record.weightKg, 0, 150),
  };
}

/** Безопасно приводит JSON-строку (или объект) к SourceCodes */
export function normalizeSourceCodes(value: unknown): SourceCodes {
  let record: Record<string, unknown> | null = null;
  if (typeof value === "string" && value.trim() !== "") {
    try {
      const parsed: unknown = JSON.parse(value);
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        record = parsed as Record<string, unknown>;
      }
    } catch {
      record = null;
    }
  } else if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    record = value as Record<string, unknown>;
  }
  if (!record) return { ...EMPTY_SOURCE_CODES };
  return {
    amazon: specString(record.amazon, 32),
    target: specString(record.target, 32),
    walmart: specString(record.walmart, 32),
    mattel: specString(record.mattel, 32),
    upc: specString(record.upc, 14),
    sku: specString(record.sku, 32),
  };
}

export interface CartItem {
  id: string;
  quantity: number;
  /** Кукла заказана в транспортной коробке (только если товар её предлагает) */
  withShipper?: boolean;
  product: Product;
}

export interface CartState {
  cartId: string | null;
  items: CartItem[];
  count: number;
  subtotal: number;
  /** Надбавка за шиппер, ₽ за единицу (из настроек сайта) */
  shipperSurcharge?: number;
}

export interface OrderInfo {
  id: string;
  number: string;
  total: number;
  /** Позиции с шиппером (готово к выводу в ЛК): выбран ли и надбавка за единицу */
  items?: { productId: number; withShipper: boolean; shipperFee: number }[];
  itemsCount: number;
}

// Настройки сайта (GET/PUT /api/settings): переключатели функционала витрины
// и полноценный редактор hero-баннеров. Управляются в админ-панели /?admin=1.

export interface SiteFeatures {
  aiAssistant: boolean;
  voiceSearch: boolean;
  account: boolean;
  cart: boolean;
  /** Прогресс до бесплатной доставки в корзине (отключается в админке) */
  deliveryProgress: boolean;
}

/** Вертикальное положение текстового блока на постере */
export type BannerTextVertical = "top" | "center" | "bottom";

/** Горизонтальное выравнивание текста на постере */
export type BannerTextAlign = "left" | "center" | "right";

/** Масштаб текста на постере */
export type BannerTextScale = "normal" | "large";

/** Цветовая схема текста: белый на затемнении или тёмный на светлой подложке */
export type BannerTextTone = "light" | "dark";

/** Положение кнопки: в потоке под текстом или в нижнем углу постера */
export type BannerButtonPlacement = "under" | "bottom-left" | "bottom-right";

/** Анимация постера: движение камеры или статичный кадр (GIF/WEBP двигаются сами) */
export type BannerAnimation = "none" | "zoom" | "pan";

/** Оформление баннера: форматирование текста, положение кнопки и анимация */
export interface BannerStyle {
  textVertical: BannerTextVertical;
  textAlign: BannerTextAlign;
  textScale: BannerTextScale;
  textTone: BannerTextTone;
  buttonPlacement: BannerButtonPlacement;
  /** Движение камеры на постере, пока баннер на экране */
  animate: BannerAnimation;
}

/** Оформление по умолчанию (совпадает с дефолтами в API настроек) */
export const DEFAULT_BANNER_STYLE: BannerStyle = {
  textVertical: "center",
  textAlign: "left",
  textScale: "normal",
  textTone: "light",
  buttonPlacement: "under",
  animate: "none",
};

/** Допустимые значения оформления (те же списки валидирует сервер /api/settings) */
export const BANNER_STYLE_VALUES = {
  textVertical: ["top", "center", "bottom"],
  textAlign: ["left", "center", "right"],
  textScale: ["normal", "large"],
  textTone: ["light", "dark"],
  buttonPlacement: ["under", "bottom-left", "bottom-right"],
  animate: ["none", "zoom", "pan"],
} satisfies Record<keyof BannerStyle, string[]>;

/** Цель перехода при клике на баннер: товар, категория, коллекция или без перехода */
export type BannerLinkType = "none" | "product" | "category" | "collection";
export const BANNER_LINK_TYPES: readonly BannerLinkType[] = [
  "none",
  "product",
  "category",
  "collection",
];

/** Куда ведёт клик по постеру баннера (настраивается отдельно для каждого баннера) */
export interface BannerLink {
  type: BannerLinkType;
  /** Товар (при type = "product") */
  productId?: number;
  /** Слаг категории (при type = "category") */
  categorySlug?: string;
  /** Слаг коллекции (при type = "collection") */
  collectionSlug?: string;
}

/** По умолчанию перехода нет: клик ведёт к каталогу (прежнее поведение) */
export const DEFAULT_BANNER_LINK: BannerLink = { type: "none" };

/** Формат слага цели перехода — тот же, что у категорий/коллекций */
const BANNER_LINK_SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,59}$/;

/**
 * Тип ссылки как он выбран в редакторе, без «схлопывания» в none при ещё не
 * заполненной цели: админ выбрал «Товар», но товар пока не выбран — пилюля
 * должна остаться «Товар», а не возвращаться к «Никуда».
 */
export function rawBannerLinkType(value: unknown): BannerLinkType {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return "none";
  const type = (value as Record<string, unknown>).type;
  return typeof type === "string" && (BANNER_LINK_TYPES as readonly string[]).includes(type)
    ? (type as BannerLinkType)
    : "none";
}

/** Мягкая нормализация ссылки из хранилища: битые или неполные значения → дефолт */
export function normalizeBannerLink(value: unknown): BannerLink {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ...DEFAULT_BANNER_LINK };
  }
  const record = value as Record<string, unknown>;
  const type =
    typeof record.type === "string" && (BANNER_LINK_TYPES as readonly string[]).includes(record.type)
      ? (record.type as BannerLinkType)
      : DEFAULT_BANNER_LINK.type;
  if (type === "product") {
    const productId =
      typeof record.productId === "number" && Number.isFinite(record.productId) && record.productId >= 1
        ? Math.round(record.productId)
        : null;
    if (productId != null) return { type, productId };
  }
  if (type === "category") {
    const categorySlug =
      typeof record.categorySlug === "string" && BANNER_LINK_SLUG_PATTERN.test(record.categorySlug)
        ? record.categorySlug
        : null;
    if (categorySlug) return { type, categorySlug };
  }
  if (type === "collection") {
    const collectionSlug =
      typeof record.collectionSlug === "string" &&
      BANNER_LINK_SLUG_PATTERN.test(record.collectionSlug)
        ? record.collectionSlug
        : null;
    if (collectionSlug) return { type, collectionSlug };
  }
  return { ...DEFAULT_BANNER_LINK };
}

/** Адрес страницы для перехода; тип «none» → null (клик ведёт к каталогу) */
export function bannerLinkHref(link: BannerLink | undefined | null): string | null {
  const normalized = normalizeBannerLink(link);
  switch (normalized.type) {
    case "product":
      return normalized.productId != null ? `/?product=${normalized.productId}` : null;
    case "category":
      return normalized.categorySlug
        ? `/?category=${encodeURIComponent(normalized.categorySlug)}`
        : null;
    case "collection":
      return normalized.collectionSlug
        ? `/?collection=${encodeURIComponent(normalized.collectionSlug)}`
        : null;
    default:
      return null;
  }
}

/** Один баннер в слайдере главной страницы */
export interface HeroBanner extends BannerStyle {
  /** Стабильный идентификатор для редактора и списка */
  id: string;
  /** Постер: /images/hero-dolls.png (стандартный) или /images/hero/<файл> */
  image: string;
  kicker: string;
  title: string;
  subtitle: string;
  ctaText: string;
  /** Переход по клику на постер */
  link: BannerLink;
}

/** Первый баннер в старом формате (совместимость с контрактом hero) */
export type HeroContent = Omit<HeroBanner, "id">;

/** Полный набор баннеров + настройки показа */
export interface HeroBannersSettings {
  items: HeroBanner[];
  /** Историческое поле (витрина всегда показывает один баннер за раз) */
  visible: number;
  /** Скорость автоматической смены в секундах */
  interval: number;
}

export interface SiteSettings {
  features: SiteFeatures;
  /** Первый баннер — для совместимости со старым контрактом */
  hero: HeroContent;
  /** Все баннеры и настройки слайдера */
  banners: HeroBannersSettings;
  /** Полоса брендов под меню */
  brandBar: BrandBarSettings;
  /** Ленты коллекций на главной (порядок = порядок отображения) */
  collectionRibbons?: CollectionRibbonsSettings;
  /** Шаблон главной: порядок настраиваемых блоков */
  homeTemplate?: { items: HomeBlock[] };
  /** Шаблоны формы товара: наборы полей и привязка к брендам */
  productFormTemplates?: ProductFormTemplatesSettings;
  /** Надбавка за шиппер (транспортную коробку), ₽ за единицу */
  shipperSurcharge?: number;
}

// Пока настройки не загрузились — считаем, что всё включено (текущее поведение)
export const DEFAULT_SITE_FEATURES: SiteFeatures = {
  aiAssistant: true,
  voiceSearch: true,
  account: true,
  cart: true,
  deliveryProgress: true,
};

export const DEFAULT_HERO_CONTENT: HeroContent = {
  ...DEFAULT_BANNER_STYLE,
  link: DEFAULT_BANNER_LINK,
  image: "/images/hero-dolls.png",
  kicker: "Неделя кукол",
  title: "Мир кукол со скидками до 40%",
  subtitle: "Модные наряды, уютные домики и фарфоровые коллекционные куклы — всё для игры и восхищения.",
  ctaText: "Смотреть каталог",
};

export const DEFAULT_HERO_BANNER: HeroBanner = {
  id: "hero-default",
  ...DEFAULT_HERO_CONTENT,
};

export const DEFAULT_HERO_BANNERS: HeroBannersSettings = {
  items: [DEFAULT_HERO_BANNER],
  visible: 1,
  interval: 6,
};

/** Пределы скорости автоматической смены, секунд */
export const HERO_INTERVAL_MIN = 2;
export const HERO_INTERVAL_MAX = 20;

/** Максимум баннеров в редакторе (валидация сервера — та же) */
export const MAX_HERO_BANNERS = 8;

/** Стандартный постер баннера (кнопка «Сбросить» в админке) */
export const DEFAULT_HERO_IMAGE = "/images/hero-dolls.png";

/**
 * Безопасно приводит ответ сервера к полному набору баннеров.
 * Если новые поля ещё не пришли (старый ответ/кэш), собирает один баннер
 * из legacy-поля hero.
 */
export function normalizeHeroBanners(settings: SiteSettings | null): HeroBannersSettings {
  if (!settings) return DEFAULT_HERO_BANNERS;
  const items = settings.banners?.items;
  if (Array.isArray(items) && items.length > 0) {
    return {
      // Старый клиент мог прислать баннеры без полей оформления/ссылки — дополняем дефолтами
      items: items.map((item) => ({
        ...DEFAULT_BANNER_STYLE,
        ...item,
        link: normalizeBannerLink(item.link),
      })),
      visible: clampHeroVisible(settings.banners.visible),
      interval: clampHeroInterval(settings.banners.interval),
    };
  }
  return {
    items: [
      {
        id: DEFAULT_HERO_BANNER.id,
        ...DEFAULT_BANNER_STYLE,
        ...(settings.hero ?? DEFAULT_HERO_CONTENT),
        link: normalizeBannerLink(settings.hero?.link),
      },
    ],
    visible: 1,
    interval: DEFAULT_HERO_BANNERS.interval,
  };
}

export function clampHeroVisible(value: number | undefined): number {
  const fallback = DEFAULT_HERO_BANNERS.visible;
  const safe = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.max(1, Math.min(3, safe));
}

export function clampHeroInterval(value: number | undefined): number {
  const safe =
    typeof value === "number" && Number.isFinite(value)
      ? Math.round(value)
      : DEFAULT_HERO_BANNERS.interval;
  return Math.max(HERO_INTERVAL_MIN, Math.min(HERO_INTERVAL_MAX, safe));
}

// ---------- Полоса брендов под меню (GET/PUT /api/settings brandBar) ----------

/** Тип цели клика по бренду: фильтр по линейке (по умолчанию) или переопределение */
export type BrandBarLinkType = "line" | "category" | "collection";
export const BRAND_BAR_LINK_TYPES: readonly BrandBarLinkType[] = ["line", "category", "collection"];

export interface BrandBarLink {
  type: BrandBarLinkType;
  /** Значение справочника «Линейка» (при type = "line") */
  line?: string;
  /** Слаг категории (при type = "category") */
  categorySlug?: string;
  /** Слаг коллекции (при type = "collection") */
  collectionSlug?: string;
}

/** Один бренд в полосе под меню */
export interface BrandBarItem {
  /** Стабильный идентификатор для редактора и drag-and-drop */
  id: string;
  /** Значение справочника «Линейка» */
  name: string;
  /** Логотип: /images/brands/<файл> или "" (белая подпись имени) */
  logo: string;
  link: BrandBarLink;
  /** Скрыт на витрине без удаления (переключатель в админке) */
  hidden: boolean;
}

export interface BrandBarSettings {
  items: BrandBarItem[];
}

export const MAX_BRAND_BAR_ITEMS = 16;
export const DEFAULT_BRAND_BAR: BrandBarSettings = { items: [] };

// ---------- Ленты коллекций на главной (GET/PUT /api/settings collectionRibbons) ----------

/** Одна лента: картинка коллекции слева + товары коллекции справа */
export interface CollectionRibbonItem {
  /** Стабильный идентификатор */
  id: string;
  /** Отображаемое имя ленты (уникальное среди лент) */
  name: string;
  /** Когда лента добавлена (ISO) — для сортировки «новые выше» */
  createdAt: string;
  /** Коллекция, на страницу которой ведёт лента (slug уникален) */
  collectionSlug: string;
  /** Картинка ленты: /images/hero/<файл> (загружается как постер баннера) */
  image: string;
  /** Скрыта с главной (данные сохраняются) */
  hidden: boolean;
}

export interface CollectionRibbonsSettings {
  items: CollectionRibbonItem[];
}

export const MAX_COLLECTION_RIBBONS = 12;
export const DEFAULT_COLLECTION_RIBBONS: CollectionRibbonsSettings = { items: [] };

// ---------- Шаблоны формы товара (GET/PUT /api/settings productFormTemplates) ----------

/** Набор полей формы редактирования товара (ключи из SPEC_LABELS) */
export interface ProductFormTemplate {
  id: string;
  name: string;
  fields: string[];
}

export interface ProductFormTemplatesSettings {
  templates: ProductFormTemplate[];
  /** Бренд (точное имя товара) → id шаблона */
  brandTemplates: Record<string, string>;
}

export const MAX_PRODUCT_FORM_TEMPLATES = 20;
export const MAX_TEMPLATE_FIELDS = 80;

export const DEFAULT_PRODUCT_FORM_TEMPLATES: ProductFormTemplatesSettings = {
  templates: [],
  brandTemplates: {},
};

/** Разбор настроек шаблонов формы: неизвестные поля/шаблоны отбрасываются. */
export function normalizeProductFormTemplates(
  settings: SiteSettings | null | undefined,
): ProductFormTemplatesSettings {
  const raw: unknown = settings?.productFormTemplates;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return DEFAULT_PRODUCT_FORM_TEMPLATES;
  }
  const record = raw as Record<string, unknown>;
  const known = new Set(Object.keys(SPEC_LABELS));

  const templates: ProductFormTemplate[] = [];
  const usedIds = new Set<string>();
  for (const entry of Array.isArray(record.templates) ? record.templates : []) {
    if (templates.length >= MAX_PRODUCT_FORM_TEMPLATES) break;
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
    const row = entry as Record<string, unknown>;
    const name = typeof row.name === "string" ? row.name.trim().slice(0, 60) : "";
    if (!name) continue;
    const baseId =
      typeof row.id === "string" && row.id.trim()
        ? row.id.trim().slice(0, 64)
        : `template-${templates.length + 1}`;
    let id = baseId;
    let suffix = 2;
    while (usedIds.has(id)) {
      id = `${baseId.slice(0, 55)}-${suffix}`;
      suffix += 1;
    }
    usedIds.add(id);
    const fields = [
      ...new Set(
        (Array.isArray(row.fields) ? row.fields : []).filter(
          (field): field is string => typeof field === "string" && known.has(field),
        ),
      ),
    ].slice(0, MAX_TEMPLATE_FIELDS);
    templates.push({ id, name, fields });
  }

  const brandTemplates: Record<string, string> = {};
  if (typeof record.brandTemplates === "object" && record.brandTemplates !== null) {
    for (const [brand, templateId] of Object.entries(
      record.brandTemplates as Record<string, unknown>,
    )) {
      if (typeof templateId !== "string" || !usedIds.has(templateId)) continue;
      const key = brand.trim().slice(0, 80);
      if (key) brandTemplates[key] = templateId;
    }
  }

  return { templates, brandTemplates };
}

/**
 * Видимые поля для бренда (без учёта регистра); null — показывать все поля
 * (шаблонов нет или бренд не привязан).
 */
export function formFieldsForBrand(
  settings: SiteSettings | null | undefined,
  brand: string,
): Set<string> | null {
  const { templates, brandTemplates } = normalizeProductFormTemplates(settings);
  if (templates.length === 0) return null;

  const wanted = brand.trim().toLowerCase();
  const templateId = Object.entries(brandTemplates).find(
    ([key]) => key.trim().toLowerCase() === wanted,
  )?.[1];
  const template = templates.find((entry) => entry.id === templateId);
  return template ? new Set(template.fields) : null;
}

// ---------- Шаблон главной (GET/PUT /api/settings homeTemplate) ----------

/** Настраиваемые блоки главной; Меню/Логотипы/Баннер фиксированы вне шаблона. */
export type HomeBlockType =
  | "categories"
  | "ribbon"
  | "hits"
  | "new"
  | "sale"
  | "clearance";

export const HOME_BLOCK_TYPES: readonly HomeBlockType[] = [
  "categories",
  "ribbon",
  "hits",
  "new",
  "sale",
  "clearance",
];

export interface HomeBlock {
  /** Стабильный идентификатор для drag-and-drop */
  id: string;
  type: HomeBlockType;
  /** Для type = "ribbon": коллекция ленты (картинка и имя - во вкладке Коллекции) */
  collectionSlug?: string;
}

export const MAX_HOME_BLOCKS = 30;

/** Дефолт = прежний вид главной (пока админ не настроил шаблон). */
export const DEFAULT_HOME_TEMPLATE: HomeBlock[] = [
  { id: "default-categories", type: "categories" },
  { id: "default-hits", type: "hits" },
  { id: "default-new", type: "new" },
  { id: "default-sale", type: "sale" },
];

/**
 * Нормализация шаблона из ответа сервера: неизвестные типы и ленты без
 * коллекции отбрасываются; пустой список означает «не настроено» → дефолт.
 */
export function normalizeHomeTemplate(
  settings: SiteSettings | null | undefined,
): HomeBlock[] {
  const raw: unknown = settings?.homeTemplate?.items;
  if (!Array.isArray(raw) || raw.length === 0) return DEFAULT_HOME_TEMPLATE;

  const items: HomeBlock[] = [];
  const usedIds = new Set<string>();
  for (const entry of raw) {
    if (items.length >= MAX_HOME_BLOCKS) break;
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
    const record = entry as Record<string, unknown>;

    const type =
      typeof record.type === "string" && (HOME_BLOCK_TYPES as readonly string[]).includes(record.type)
        ? (record.type as HomeBlockType)
        : null;
    if (type === null) continue;

    const collectionSlug =
      type === "ribbon" &&
      typeof record.collectionSlug === "string" &&
      BANNER_LINK_SLUG_PATTERN.test(record.collectionSlug)
        ? record.collectionSlug
        : undefined;
    if (type === "ribbon" && collectionSlug === undefined) continue;

    const baseId =
      typeof record.id === "string" && record.id.trim()
        ? record.id.trim().slice(0, 64)
        : `${type}-${items.length + 1}`;
    let id = baseId;
    let suffix = 2;
    while (usedIds.has(id)) {
      id = `${baseId.slice(0, 55)}-${suffix}`;
      suffix += 1;
    }
    usedIds.add(id);

    items.push({ id, type, ...(collectionSlug ? { collectionSlug } : {}) });
  }

  return items.length > 0 ? items : DEFAULT_HOME_TEMPLATE;
}

/** Куда ведёт лента: страница коллекции */
export function collectionRibbonHref(item: CollectionRibbonItem): string {
  return `/?collection=${item.collectionSlug}`;
}

/** Строгий разбор ответа сервера: битые ленты отбрасываются. */
export function normalizeCollectionRibbons(
  settings: SiteSettings | null | undefined,
): CollectionRibbonItem[] {
  const raw: unknown = settings?.collectionRibbons?.items;
  if (!Array.isArray(raw)) return [];

  const items: CollectionRibbonItem[] = [];
  const usedIds = new Set<string>();

  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
    const record = entry as Record<string, unknown>;

    const collectionSlug =
      typeof record.collectionSlug === "string" && BANNER_LINK_SLUG_PATTERN.test(record.collectionSlug)
        ? record.collectionSlug
        : null;
    const image =
      typeof record.image === "string" && /^\/images\/hero\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(record.image)
        ? record.image
        : null;
    if (collectionSlug === null || image === null) continue;

    const baseId =
      typeof record.id === "string" && record.id.trim()
        ? record.id.trim().slice(0, 64)
        : `ribbon-${collectionSlug}`;
    let id = baseId;
    let suffix = 2;
    while (usedIds.has(id)) {
      id = `${baseId.slice(0, 55)}-${suffix}`;
      suffix += 1;
    }
    usedIds.add(id);

    const name =
      typeof record.name === "string" && record.name.trim()
        ? record.name.trim().slice(0, 80)
        : collectionSlug;
    const createdAt =
      typeof record.createdAt === "string" && !Number.isNaN(Date.parse(record.createdAt))
        ? new Date(record.createdAt).toISOString()
        : "";
    items.push({ id, name, createdAt, collectionSlug, image, hidden: record.hidden === true });
    if (items.length >= MAX_COLLECTION_RIBBONS) break;
  }

  return items;
}

/** Путь загруженного логотипа (свой public-каталог, без чужих хостов) */
const BRAND_LOGO_PATTERN = /^\/images\/brands\/[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** Лимит имени — тот же, что у значения справочника «Линейка» */
const BRAND_NAME_MAX = 80;

/** Мягкая нормализация ссылки бренда: битые значения → фильтр по линейке */
function normalizeBrandLink(value: unknown, fallbackName: string): BrandBarLink {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { type: "line", line: fallbackName };
  }
  const record = value as Record<string, unknown>;
  const type =
    typeof record.type === "string" && (BRAND_BAR_LINK_TYPES as readonly string[]).includes(record.type)
      ? (record.type as BrandBarLinkType)
      : "line";
  if (type === "category") {
    const categorySlug =
      typeof record.categorySlug === "string" && BANNER_LINK_SLUG_PATTERN.test(record.categorySlug)
        ? record.categorySlug
        : null;
    if (categorySlug) return { type, categorySlug };
  }
  if (type === "collection") {
    const collectionSlug =
      typeof record.collectionSlug === "string" && BANNER_LINK_SLUG_PATTERN.test(record.collectionSlug)
        ? record.collectionSlug
        : null;
    if (collectionSlug) return { type, collectionSlug };
  }
  const line = specString(record.line, BRAND_NAME_MAX) || fallbackName;
  return { type: "line", line };
}

/**
 * Безопасно приводит ответ сервера к списку брендов полосы.
 * Старые ответы без brandBar (кэш) и битые элементы отбрасываются.
 */
export function normalizeBrandBar(settings: SiteSettings | null | undefined): BrandBarItem[] {
  // Вход — недоверенные данные (кэш, старый ответ API): работаем через unknown
  const raw: unknown = settings?.brandBar?.items;
  if (!Array.isArray(raw)) return [];
  const items: BrandBarItem[] = [];
  const usedIds = new Set<string>();
  for (const [index, entry] of (raw as unknown[]).entries()) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
    const record = entry as Record<string, unknown>;
    const name = specString(record.name, BRAND_NAME_MAX);
    if (!name) continue;
    // Логотип: пустая строка (белая подпись) или валидный путь; иное бракует элемент
    if (typeof record.logo !== "string" || (record.logo !== "" && !BRAND_LOGO_PATTERN.test(record.logo))) continue;
    const logo = record.logo;
    const baseId = typeof record.id === "string" && record.id.trim() ? record.id.trim().slice(0, 64) : `brand-${index + 1}`;
    let id = baseId;
    let suffix = 2;
    while (usedIds.has(id)) {
      id = `${baseId.slice(0, 55)}-${suffix}`;
      suffix += 1;
    }
    usedIds.add(id);
    items.push({
      id,
      name,
      logo,
      link: normalizeBrandLink(record.link, name),
      hidden: record.hidden === true,
    });
  }
  return items;
}

/** Адрес страницы для перехода; неопределённая цель → null (клик ведёт к каталогу) */
export function brandBarHref(item: BrandBarItem): string | null {
  switch (item.link.type) {
    case "line":
      return item.link.line ? `/?line=${encodeURIComponent(item.link.line)}` : null;
    case "category":
      return item.link.categorySlug ? `/?category=${encodeURIComponent(item.link.categorySlug)}` : null;
    case "collection":
      return item.link.collectionSlug ? `/?collection=${encodeURIComponent(item.link.collectionSlug)}` : null;
    default:
      return null;
  }
}
