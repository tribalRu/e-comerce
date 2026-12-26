// GET/PUT /api/settings — настройки витрины (CMS): переключатели фич и баннеры.
//
// Контракт ответа:
// {
//   features: { aiAssistant, voiceSearch, account, cart },
//   hero: { image, kicker, title, subtitle, ctaText },        // первый баннер (legacy)
//   banners: {
//     items: [{ id, image, kicker, title, subtitle, ctaText,
//               textVertical, textAlign, textScale, textTone, buttonPlacement, animate,
//               link: { type: none | product | category | collection,
//                       productId? | categorySlug? | collectionSlug? } }],
//     visible: 1..3,                                           // историческое поле:
//                                                              // витрина всегда показывает
//                                                              // один баннер за раз
//     interval: 2..20                                          // скорость смены, секунд
//   }
//   brandBar: { items: [{ id, name, logo, link }] }            // полоса брендов под меню
// }
// Оформление баннера (опционально в PUT, значения из фиксированных списков):
//   textVertical: top | center | bottom — положение текстового блока;
//   textAlign: left | center — выравнивание текста;
//   textScale: normal | large — размер текста;
//   textTone: light | dark — белый текст на затемнении или тёмный на светлой подложке;
//   buttonPlacement: under | bottom-left | bottom-right — кнопка под текстом или в углу;
//   animate: none | zoom | pan — движение камеры на постере; GIF/WEBP-анимации
//     двигаются сами независимо от этого поля.
//
// hero/image — постер баннера: «/images/hero-dolls.png» (стандартный) или
// «/images/hero/<файл>» (загруженный через POST /api/upload/hero); файл должен
// существовать в public/images (иначе 400).
//
// GET гарантирует наличие singleton-строки SiteSettings id=1 (создаёт с дефолтами).
// PUT: { features?, hero?, banners? } — все ключи и поля опциональны; upsert
// строки id=1; возвращает полную структуру, как GET. При сохранении полного
// списка баннеров legacy-поля hero синхронизируются с первым баннером, поэтому
// старый контракт продолжает работать.
//
// Слой доступа: обычно используется типизированный делегат db.siteSettings. Исключение —
// долго живущий dev-сервер, запущенный ДО перегенерации Prisma Client (`bun run db:push`
// с новой моделью): глобальный синглтон из src/lib/db.ts держит старый экземпляр клиента
// без SiteSettings, поэтому пока сервер не перезапущен, настройки читаются/пишутся сырым
// SQL через $queryRaw/$executeRaw (таблица уже создана db:push). После перезапуска
// dev-сервера делегат появляется и используется автоматически.

import { NextResponse, type NextRequest } from "next/server";
import { stat } from "fs/promises";
import path from "path";
import { randomUUID } from "node:crypto";
import type { SiteSettings } from "@prisma/client";
import {
  HOME_BLOCK_TYPES,
  SPEC_LABELS,
  MAX_PRODUCT_FORM_TEMPLATES,
  normalizeProductFormTemplates,
  MAX_BRAND_BAR_ITEMS,
  MAX_HOME_BLOCKS,
  normalizeHomeTemplate,
  MAX_COLLECTION_RIBBONS,
  normalizeBrandBar,
  normalizeCollectionRibbons,
  type CollectionRibbonItem,
  type HomeBlock,
  type ProductFormTemplate,
  type BrandBarItem,
  type SiteSettings as StorefrontSettings,
} from "@/components/shop/types";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/admin-auth";
import { isPublished } from "@/lib/product-filters";
import { publicDir } from "@/lib/public-dir";

// Маппинг ключей features из API на поля модели
const FEATURE_FIELDS = {
  aiAssistant: "aiAssistantEnabled",
  voiceSearch: "voiceSearchEnabled",
  account: "accountEnabled",
  cart: "cartEnabled",
  deliveryProgress: "deliveryProgressEnabled",
} as const;

type FeatureKey = keyof typeof FEATURE_FIELDS;

/** Один баннер в слайдере — оформление (форматирование текста, кнопка) + контент */
const BANNER_TEXT_VERTICALS = ["top", "center", "bottom"] as const;
const BANNER_TEXT_ALIGNS = ["left", "center", "right"] as const;
const BANNER_TEXT_SCALES = ["normal", "large"] as const;
const BANNER_TEXT_TONES = ["light", "dark"] as const;
const BANNER_BUTTON_PLACEMENTS = ["under", "bottom-left", "bottom-right"] as const;
const BANNER_ANIMATIONS = ["none", "zoom", "pan"] as const;

type BannerTextVertical = (typeof BANNER_TEXT_VERTICALS)[number];
type BannerTextAlign = (typeof BANNER_TEXT_ALIGNS)[number];
type BannerTextScale = (typeof BANNER_TEXT_SCALES)[number];
type BannerTextTone = (typeof BANNER_TEXT_TONES)[number];
type BannerButtonPlacement = (typeof BANNER_BUTTON_PLACEMENTS)[number];
type BannerAnimation = (typeof BANNER_ANIMATIONS)[number];

type BannerStyle = {
  /** Положение текстового блока по вертикали */
  textVertical: BannerTextVertical;
  /** Выравнивание текста по горизонтали */
  textAlign: BannerTextAlign;
  /** Масштаб текста */
  textScale: BannerTextScale;
  /** Цветовая схема текста (белый на затемнении / тёмный на светлой подложке) */
  textTone: BannerTextTone;
  /** Положение кнопки (под текстом / в нижнем углу) */
  buttonPlacement: BannerButtonPlacement;
  /** Анимация постера (камера / статичный кадр; GIF и WEBP двигаются сами) */
  animate: BannerAnimation;
};

/** Оформление по умолчанию (совпадает с DEFAULT_BANNER_STYLE в types.ts) */
const DEFAULT_BANNER_STYLE: BannerStyle = {
  textVertical: "center",
  textAlign: "left",
  textScale: "normal",
  textTone: "light",
  buttonPlacement: "under",
  animate: "none",
};

/** Цели перехода при клике на баннер (зеркало types.ts — общий контракт) */
const BANNER_LINK_TYPES = ["none", "product", "category", "collection"] as const;
type BannerLinkType = (typeof BANNER_LINK_TYPES)[number];

/** Куда ведёт клик по постеру баннера */
type BannerLink = {
  type: BannerLinkType;
  productId?: number;
  categorySlug?: string;
  collectionSlug?: string;
};

/** Слаг цели перехода — тот же формат, что у категорий/коллекций */
const BANNER_LINK_SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,59}$/;

/** Безопасно берёт значение оформления из сохранённого JSON (иначе — дефолт) */
function pickStyle<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

type HeroBanner = BannerStyle & {
  id: string;
  image: string;
  kicker: string;
  title: string;
  subtitle: string;
  ctaText: string;
  /** Переход по клику на постер (появился позже старых записей — дополняем дефолтом) */
  link: BannerLink;
};

/** Мягкая нормализация ссылки из сохранённого JSON (битые значения → дефолт «none») */
function normalizeBannerLink(value: unknown): BannerLink {
  const fallback: BannerLink = { type: "none" };
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return fallback;
  }
  const record = value as Record<string, unknown>;
  const type = pickStyle(record.type, BANNER_LINK_TYPES, "none");
  if (type === "product") {
    const productId =
      typeof record.productId === "number" &&
      Number.isFinite(record.productId) &&
      record.productId >= 1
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
  return fallback;
}

/**
 * Жёсткая проверка ссылки на переход (PUT): тип должен быть из списка, а объект
 * цели — существовать в БД. Старые записи могло писать до появления этой настройки
 * — при чтении хранилища работает мягкая normalizeBannerLink, а тут ошибки отклоняем.
 */
async function parseBannerLink(
  value: unknown
): Promise<{ ok: true; value: BannerLink } | { ok: false; error: string }> {
  if (value === undefined) {
    return { ok: true, value: { type: "none" } };
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, error: "Ссылка на переход должна быть объектом" };
  }
  const record = value as Record<string, unknown>;
  if (typeof record.type !== "string" || !(BANNER_LINK_TYPES as readonly string[]).includes(record.type)) {
    return {
      ok: false,
      error: "Тип перехода должен быть «none», «product», «category» или «collection»",
    };
  }
  const type = record.type as BannerLinkType;
  if (type === "none") {
    return { ok: true, value: { type } };
  }
  if (type === "product") {
    const id = record.productId;
    if (typeof id !== "number" || !Number.isInteger(id) || id < 1) {
      return { ok: false, error: "Для перехода выберите конкретный товар" };
    }
    const product = await db.product.findUnique({
      where: { id },
      select: { id: true, status: true },
    });
    if (!product) return { ok: false, error: "Товар для перехода не найден" };
    // Баннер на витрине должен вести только к опубликованному товару:
    // черновик посетителю недоступен, ссылка была бы битой.
    if (!isPublished(product)) {
      return { ok: false, error: "Товар для баннера должен быть опубликован" };
    }
    return { ok: true, value: { type, productId: id } };
  }
  if (type === "category") {
    const slug = record.categorySlug;
    if (typeof slug !== "string" || !BANNER_LINK_SLUG_PATTERN.test(slug)) {
      return { ok: false, error: "Для перехода выберите конкретную категорию" };
    }
    const exists = await db.category.findUnique({ where: { slug }, select: { id: true } });
    if (!exists) return { ok: false, error: "Категория для перехода не найдена" };
    return { ok: true, value: { type, categorySlug: slug } };
  }
  const slug = record.collectionSlug;
  if (typeof slug !== "string" || !BANNER_LINK_SLUG_PATTERN.test(slug)) {
    return { ok: false, error: "Для перехода выберите конкретную коллекцию" };
  }
  const exists = await db.collection.findUnique({ where: { slug }, select: { id: true } });
  if (!exists) return { ok: false, error: "Коллекция для перехода не найдена" };
  return { ok: true, value: { type, collectionSlug: slug } };
}

// Поля модели, которые разрешено менять через PUT
type SettingsFields = {
  aiAssistantEnabled?: boolean;
  voiceSearchEnabled?: boolean;
  accountEnabled?: boolean;
  cartEnabled?: boolean;
  deliveryProgressEnabled?: boolean;
  heroImage?: string;
  heroKicker?: string;
  heroTitle?: string;
  heroSubtitle?: string;
  heroCtaText?: string;
  heroBanners?: string;
  heroVisible?: number;
  heroInterval?: number;
  brandBar?: string;
  collectionRibbons?: string;
  homeTemplate?: string;
  productFormTemplates?: string;
  /** Надбавка за шиппер (транспортную коробку), ₽ за единицу */
  shipperSurcharge?: number;
  /** Чат поддержки: включён и JSON расписания */
  supportChatEnabled?: boolean;
  supportSchedule?: string;
};

// Дефолты (совпадают с дефолтами полей в prisma/schema.prisma)
const SETTINGS_DEFAULTS = {
  aiAssistantEnabled: true,
  voiceSearchEnabled: true,
  accountEnabled: true,
  cartEnabled: true,
  deliveryProgressEnabled: true,
  heroImage: "/images/hero-dolls.png",
  heroKicker: "Неделя кукол",
  heroTitle: "Мир кукол со скидками до 40%",
  heroSubtitle:
    "Модные наряды, уютные домики и фарфоровые коллекционные куклы — всё для игры и восхищения.",
  heroCtaText: "Смотреть каталог",
  heroBanners: "[]",
  heroVisible: 1,
  heroInterval: 6,
  brandBar: "[]",
  collectionRibbons: "[]",
  homeTemplate: "[]",
  productFormTemplates: "{}",
  shipperSurcharge: 0,
  supportChatEnabled: false,
  supportSchedule: "{}",
} satisfies SettingsFields;

/** Стандартный постер баннера */
const DEFAULT_HERO_IMAGE = "/images/hero-dolls.png";

/** Текст кнопки по умолчанию */
const DEFAULT_HERO_CTA = "Смотреть каталог";

/** Пределы редактора баннеров (те же, что в src/components/shop/types.ts) */
const MAX_HERO_BANNERS = 8;
const HERO_VISIBLE_MIN = 1;
const HERO_VISIBLE_MAX = 3;
const HERO_INTERVAL_MIN = 2;
const HERO_INTERVAL_MAX = 20;

/** Постер из /images/hero/<файл> (имя не начинается с точки — без «..») */
const HERO_IMAGE_PATTERN = /^\/images\/hero\/[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** Проверка существования файла постера в public/images */
async function heroImageExists(image: string): Promise<boolean> {
  try {
    const relative =
      image === DEFAULT_HERO_IMAGE
        ? path.join("images", "hero-dolls.png")
        : path.join("images", "hero", image.slice("/images/hero/".length));
    const info = await stat(path.join(publicDir(), relative));
    return info.isFile();
  } catch {
    return false;
  }
}

/** Логотип бренда: путь из своего public-каталога (клиентская нормализация — та же) */
const BRAND_LOGO_PATTERN = /^\/images\/brands\/[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** Проверка существования файла логотипа бренда */
async function brandLogoExists(logo: string): Promise<boolean> {
  try {
    const info = await stat(path.join(publicDir(), logo.slice(1)));
    return info.isFile();
  } catch {
    return false;
  }
}

/** Валидация постера: путь + реальное наличие файла */
async function parseHeroImage(
  value: unknown
): Promise<{ ok: true; value: string } | { ok: false; error: string }> {
  if (typeof value !== "string") {
    return { ok: false, error: "Постер баннера должен быть строкой" };
  }
  const poster = value.trim();
  if (poster.length > 200) {
    return { ok: false, error: "Адрес постера не длиннее 200 символов" };
  }
  if (poster !== DEFAULT_HERO_IMAGE && !HERO_IMAGE_PATTERN.test(poster)) {
    return {
      ok: false,
      error: "Постер должен быть «/images/hero-dolls.png» или «/images/hero/<файл>»",
    };
  }
  if (!(await heroImageExists(poster))) {
    return { ok: false, error: "Файл постера не найден" };
  }
  return { ok: true, value: poster };
}

/** Валидация текстового поля баннера */
function parseHeroText(
  value: unknown,
  label: string,
  maxLength: number,
  required: boolean
): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof value !== "string") {
    return { ok: false, error: `${label} должен быть строкой` };
  }
  if (required && value.trim().length === 0) {
    return { ok: false, error: `${label} не может быть пустым` };
  }
  if (value.length > maxLength) {
    return { ok: false, error: `${label} не длиннее ${maxLength} символов` };
  }
  return { ok: true, value };
}

/** Читает сохранённый JSON-массив баннеров (невалидные элементы отбрасываются) */
function parseStoredBanners(raw: unknown): HeroBanner[] {
  if (typeof raw !== "string") return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    const banners: HeroBanner[] = [];
    const usedIds = new Set<string>();
    for (const [index, item] of data.slice(0, MAX_HERO_BANNERS).entries()) {
      if (typeof item !== "object" || item === null || Array.isArray(item)) continue;
      const record = item as Record<string, unknown>;
      const image =
        typeof record.image === "string" && record.image.trim()
          ? record.image.trim()
          : DEFAULT_HERO_IMAGE;
      const title = typeof record.title === "string" ? record.title : "";
      if (!title.trim()) continue;
      const baseId =
        typeof record.id === "string" && record.id.trim()
          ? record.id.trim().slice(0, 64)
          : `hero-${index + 1}`;
      let id = baseId;
      let suffix = 2;
      while (usedIds.has(id)) {
        id = `${baseId.slice(0, 55)}-${suffix}`;
        suffix += 1;
      }
      usedIds.add(id);
      banners.push({
        id,
        image,
        kicker: typeof record.kicker === "string" ? record.kicker : "",
        title,
        subtitle: typeof record.subtitle === "string" ? record.subtitle : "",
        ctaText:
          typeof record.ctaText === "string" ? record.ctaText.trim() : DEFAULT_HERO_CTA,
        // Оформление появилось позже записей старого формата — дополняем дефолтами
        textVertical: pickStyle(
          record.textVertical,
          BANNER_TEXT_VERTICALS,
          DEFAULT_BANNER_STYLE.textVertical
        ),
        textAlign: pickStyle(record.textAlign, BANNER_TEXT_ALIGNS, DEFAULT_BANNER_STYLE.textAlign),
        textScale: pickStyle(record.textScale, BANNER_TEXT_SCALES, DEFAULT_BANNER_STYLE.textScale),
        textTone: pickStyle(record.textTone, BANNER_TEXT_TONES, DEFAULT_BANNER_STYLE.textTone),
        buttonPlacement: pickStyle(
          record.buttonPlacement,
          BANNER_BUTTON_PLACEMENTS,
          DEFAULT_BANNER_STYLE.buttonPlacement
        ),
        animate: pickStyle(
          record.animate,
          BANNER_ANIMATIONS,
          DEFAULT_BANNER_STYLE.animate
        ),
        // Переход по клику появился позже старых записей — дополняем дефолтом
        link: normalizeBannerLink(record.link),
      });
    }
    return banners;
  } catch {
    return [];
  }
}

/** Читает сохранённый JSON-массив брендов полосы (нормализация клиентских типов) */
function parseStoredBrandBar(raw: unknown): BrandBarItem[] {
  if (typeof raw !== "string") return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return normalizeBrandBar({ brandBar: { items: data } } as StorefrontSettings);
  } catch {
    return [];
  }
}

// Разбор сохранённого JSON-массива лент коллекций (формализует прежние данные)
function parseStoredCollectionRibbons(raw: unknown): CollectionRibbonItem[] {
  if (typeof raw !== "string") return [];
  try {
    return normalizeCollectionRibbons({
      collectionRibbons: { items: JSON.parse(raw) },
    } as StorefrontSettings);
  } catch {
    return [];
  }
}

/** Разбор сохранённого шаблона главной (пустой/битый - дефолт). */
function parseStoredHomeTemplate(raw: unknown): HomeBlock[] {
  if (typeof raw !== "string") return normalizeHomeTemplate(null);
  try {
    return normalizeHomeTemplate({
      homeTemplate: { items: JSON.parse(raw) },
    } as StorefrontSettings);
  } catch {
    return normalizeHomeTemplate(null);
  }
}

/** Разбор сохранённых шаблонов формы товара (битый JSON - пустой набор). */
function parseStoredProductFormTemplates(raw: unknown): ReturnType<typeof normalizeProductFormTemplates> {
  if (typeof raw !== "string") return normalizeProductFormTemplates(null);
  try {
    return normalizeProductFormTemplates({
      productFormTemplates: JSON.parse(raw),
    } as StorefrontSettings);
  } catch {
    return normalizeProductFormTemplates(null);
  }
}/** Первый баннер из legacy-полей */
function legacyBanner(settings: SiteSettings): HeroBanner {
  return {
    ...DEFAULT_BANNER_STYLE,
    id: "hero-default",
    image: settings.heroImage,
    kicker: settings.heroKicker,
    title: settings.heroTitle,
    subtitle: settings.heroSubtitle,
    ctaText: settings.heroCtaText,
    link: { type: "none" },
  };
}

/** Все баннеры: сохранённый список, а если его нет — legacy-баннер */
function collectBanners(settings: SiteSettings): HeroBanner[] {
  const stored = parseStoredBanners(settings.heroBanners);
  return stored.length > 0 ? stored : [legacyBanner(settings)];
}

/** Сколько баннеров видно одновременно (страховка от ручных правок БД) */
function safeVisible(value: number): number {
  return Number.isInteger(value) && value >= HERO_VISIBLE_MIN && value <= HERO_VISIBLE_MAX
    ? value
    : SETTINGS_DEFAULTS.heroVisible;
}

/** Скорость смены в секундах (страховка от ручных правок БД) */
function safeInterval(value: number): number {
  return Number.isInteger(value) && value >= HERO_INTERVAL_MIN && value <= HERO_INTERVAL_MAX
    ? value
    : SETTINGS_DEFAULTS.heroInterval;
}

// Полный ответ API из строки настроек
function toSettingsResponse(settings: SiteSettings) {
  return {
    features: {
      aiAssistant: settings.aiAssistantEnabled,
      voiceSearch: settings.voiceSearchEnabled,
      account: settings.accountEnabled,
      cart: settings.cartEnabled,
      deliveryProgress: settings.deliveryProgressEnabled,
    },
    hero: {
      image: settings.heroImage,
      kicker: settings.heroKicker,
      title: settings.heroTitle,
      subtitle: settings.heroSubtitle,
      ctaText: settings.heroCtaText,
    },
    banners: {
      items: collectBanners(settings),
      visible: safeVisible(settings.heroVisible),
      interval: safeInterval(settings.heroInterval),
    },
    brandBar: {
      items: parseStoredBrandBar(settings.brandBar),
    },
    collectionRibbons: { items: parseStoredCollectionRibbons(settings.collectionRibbons) },
    homeTemplate: { items: parseStoredHomeTemplate(settings.homeTemplate) },
    productFormTemplates: parseStoredProductFormTemplates(settings.productFormTemplates),
    shipperSurcharge: settings.shipperSurcharge,
  };
}

// Сырая строка SiteSettings (SQLite хранит boolean как 0/1)
type SettingsRow = {
  id: number;
  aiAssistantEnabled: number;
  voiceSearchEnabled: number;
  accountEnabled: number;
  cartEnabled: number;
  deliveryProgressEnabled: number;
  heroImage: string;
  heroKicker: string;
  heroTitle: string;
  heroSubtitle: string;
  heroCtaText: string;
  heroBanners: string;
  heroVisible: number;
  heroInterval: number;
  brandBar: string;
  collectionRibbons: string;
  homeTemplate: string;
  productFormTemplates: string;
  shipperSurcharge: number;
  supportChatEnabled: number;
  supportSchedule: string;
  updatedAt: Date;
};

function rowToSettings(row: SettingsRow): SiteSettings {
  return {
    id: row.id,
    aiAssistantEnabled: Boolean(row.aiAssistantEnabled),
    voiceSearchEnabled: Boolean(row.voiceSearchEnabled),
    accountEnabled: Boolean(row.accountEnabled),
    cartEnabled: Boolean(row.cartEnabled),
    deliveryProgressEnabled: Boolean(row.deliveryProgressEnabled),
    heroImage: row.heroImage,
    heroKicker: row.heroKicker,
    heroTitle: row.heroTitle,
    heroSubtitle: row.heroSubtitle,
    heroCtaText: row.heroCtaText,
    heroBanners: row.heroBanners,
    heroVisible: row.heroVisible,
    heroInterval: row.heroInterval,
    brandBar: row.brandBar,
    collectionRibbons: row.collectionRibbons,
    homeTemplate: row.homeTemplate,
    productFormTemplates: row.productFormTemplates,
    shipperSurcharge: row.shipperSurcharge,
    supportChatEnabled: Boolean(row.supportChatEnabled),
    supportSchedule: row.supportSchedule,
    updatedAt: row.updatedAt,
  };
}

// Есть ли у текущего экземпляра клиента типизированный делегат SiteSettings
function hasSettingsModel(): boolean {
  return "siteSettings" in db;
}

async function readSettings(): Promise<SiteSettings | null> {
  if (hasSettingsModel()) {
    return db.siteSettings.findUnique({ where: { id: 1 } });
  }
  const rows = await db.$queryRaw<SettingsRow[]>`
    SELECT id, aiAssistantEnabled, voiceSearchEnabled, accountEnabled, cartEnabled,
           heroImage, heroKicker, heroTitle, heroSubtitle, heroCtaText,
           heroBanners, heroVisible, heroInterval, brandBar, collectionRibbons, homeTemplate, productFormTemplates, shipperSurcharge, supportChatEnabled, supportSchedule, updatedAt
    FROM SiteSettings WHERE id = 1`;
  return rows.length > 0 ? rowToSettings(rows[0]) : null;
}

async function createSettings(fields: SettingsFields): Promise<SiteSettings> {
  if (hasSettingsModel()) {
    return db.siteSettings.create({ data: { id: 1, ...fields } });
  }
  const values = { ...SETTINGS_DEFAULTS, ...fields };
  const updatedAt = new Date();
  await db.$executeRaw`
    INSERT INTO SiteSettings
      (id, aiAssistantEnabled, voiceSearchEnabled, accountEnabled, cartEnabled,
       heroImage, heroKicker, heroTitle, heroSubtitle, heroCtaText,
       heroBanners, heroVisible, heroInterval, brandBar, collectionRibbons, homeTemplate, productFormTemplates, shipperSurcharge, supportChatEnabled, supportSchedule, updatedAt)
    VALUES
      (1, ${values.aiAssistantEnabled ? 1 : 0}, ${values.voiceSearchEnabled ? 1 : 0},
       ${values.accountEnabled ? 1 : 0}, ${values.cartEnabled ? 1 : 0},
       ${values.heroImage}, ${values.heroKicker}, ${values.heroTitle}, ${values.heroSubtitle},
       ${values.heroCtaText}, ${values.heroBanners}, ${values.heroVisible},
       ${values.heroInterval}, ${values.brandBar}, ${values.collectionRibbons}, ${values.homeTemplate}, ${values.productFormTemplates}, ${values.shipperSurcharge}, ${values.supportChatEnabled ? 1 : 0}, ${values.supportSchedule}, ${updatedAt})`;
  return { id: 1, ...values, updatedAt };
}

async function updateSettings(fields: SettingsFields): Promise<SiteSettings> {
  if (hasSettingsModel()) {
    return db.siteSettings.update({ where: { id: 1 }, data: fields });
  }
  const assignments: string[] = [];
  const params: unknown[] = [];
  const push = (column: string, value: unknown) => {
    assignments.push(`${column} = ?`);
    params.push(value);
  };
  if (fields.aiAssistantEnabled !== undefined) {
    push("aiAssistantEnabled", fields.aiAssistantEnabled ? 1 : 0);
  }
  if (fields.voiceSearchEnabled !== undefined) {
    push("voiceSearchEnabled", fields.voiceSearchEnabled ? 1 : 0);
  }
  if (fields.accountEnabled !== undefined) {
    push("accountEnabled", fields.accountEnabled ? 1 : 0);
  }
  if (fields.cartEnabled !== undefined) {
    push("cartEnabled", fields.cartEnabled ? 1 : 0);
  if (fields.deliveryProgressEnabled !== undefined) {
    push("deliveryProgressEnabled", fields.deliveryProgressEnabled ? 1 : 0);
  }
  }
  if (fields.heroImage !== undefined) {
    push("heroImage", fields.heroImage);
  }
  if (fields.heroKicker !== undefined) {
    push("heroKicker", fields.heroKicker);
  }
  if (fields.heroTitle !== undefined) {
    push("heroTitle", fields.heroTitle);
  }
  if (fields.heroSubtitle !== undefined) {
    push("heroSubtitle", fields.heroSubtitle);
  }
  if (fields.heroCtaText !== undefined) {
    push("heroCtaText", fields.heroCtaText);
  }
  if (fields.heroBanners !== undefined) {
    push("heroBanners", fields.heroBanners);
  }
  if (fields.heroVisible !== undefined) {
    push("heroVisible", fields.heroVisible);
  }
  if (fields.heroInterval !== undefined) {
    push("heroInterval", fields.heroInterval);
  }
  if (fields.brandBar !== undefined) {
    push("brandBar", fields.brandBar);
  }
  if (fields.collectionRibbons !== undefined) {
    push("collectionRibbons", fields.collectionRibbons);
  }
  if (fields.homeTemplate !== undefined) {
    push("homeTemplate", fields.homeTemplate);
  }
  if (fields.productFormTemplates !== undefined) {
    push("productFormTemplates", fields.productFormTemplates);
  }
  if (fields.shipperSurcharge !== undefined) {
    push("shipperSurcharge", fields.shipperSurcharge);
  }
  if (fields.supportChatEnabled !== undefined) {
    push("supportChatEnabled", fields.supportChatEnabled ? 1 : 0);
  }
  if (fields.supportSchedule !== undefined) {
    push("supportSchedule", fields.supportSchedule);
  }
  push("updatedAt", new Date());
  await db.$executeRawUnsafe(
    `UPDATE SiteSettings SET ${assignments.join(", ")} WHERE id = 1`,
    ...params
  );
  const settings = await readSettings();
  if (!settings) {
    throw new Error("Строка SiteSettings не найдена после обновления");
  }
  return settings;
}

// Гарантирует наличие singleton-строки id=1 (с дефолтами)
async function getOrCreateSettings(): Promise<SiteSettings> {
  const existing = await readSettings();
  if (existing) {
    return existing;
  }
  try {
    return await createSettings({});
  } catch {
    // Строку мог параллельно создать другой запрос — читаем её
    const settings = await readSettings();
    if (!settings) {
      throw new Error("Не удалось создать строку SiteSettings");
    }
    return settings;
  }
}

export async function GET() {
  try {
    const settings = await getOrCreateSettings();
    return NextResponse.json(toSettingsResponse(settings));
  } catch (error) {
    console.error("GET /api/settings:", error);
    return NextResponse.json({ error: "Внутренняя ошибка сервера" }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const denied = requireAdmin(request);
    if (denied) return denied;

    const body = await request.json().catch(() => null);

    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return NextResponse.json({ error: "Некорректное тело запроса" }, { status: 400 });
    }
    const raw = body as Record<string, unknown>;

    const fields: SettingsFields = {};

    // features: объект; значения только boolean (иначе 400); известные ключи применяются
    if (raw.features !== undefined) {
      if (
        typeof raw.features !== "object" ||
        raw.features === null ||
        Array.isArray(raw.features)
      ) {
        return NextResponse.json(
          { error: "Поле features должно быть объектом" },
          { status: 400 }
        );
      }
      const features = raw.features as Record<string, unknown>;
      for (const [key, value] of Object.entries(features)) {
        if (typeof value !== "boolean") {
          return NextResponse.json(
            { error: "Значения features должны быть true или false" },
            { status: 400 }
          );
        }
        const field = FEATURE_FIELDS[key as FeatureKey];
        if (field) {
          fields[field] = value;
        }
      }
    }

    // hero: legacy-поля первого баннера (kicker ≤ 60, title ≤ 140, subtitle ≤ 220,
    // ctaText ≤ 40). При сохранении banners.items эти значения перезапишутся первым
    // баннером — новый контракт главнее.
    if (raw.hero !== undefined) {
      if (typeof raw.hero !== "object" || raw.hero === null || Array.isArray(raw.hero)) {
        return NextResponse.json(
          { error: "Поле hero должно быть объектом" },
          { status: 400 }
        );
      }
      const hero = raw.hero as Record<string, unknown>;

      if (hero.image !== undefined) {
        const image = await parseHeroImage(hero.image);
        if (!image.ok) {
          return NextResponse.json({ error: image.error }, { status: 400 });
        }
        fields.heroImage = image.value;
      }

      if (hero.kicker !== undefined) {
        const kicker = parseHeroText(hero.kicker, "Надзаголовок баннера", 60, false);
        if (!kicker.ok) {
          return NextResponse.json({ error: kicker.error }, { status: 400 });
        }
        fields.heroKicker = kicker.value;
      }

      if (hero.title !== undefined) {
        const title = parseHeroText(hero.title, "Заголовок баннера", 140, true);
        if (!title.ok) {
          return NextResponse.json({ error: title.error }, { status: 400 });
        }
        fields.heroTitle = title.value;
      }

      if (hero.subtitle !== undefined) {
        const subtitle = parseHeroText(hero.subtitle, "Подзаголовок баннера", 220, false);
        if (!subtitle.ok) {
          return NextResponse.json({ error: subtitle.error }, { status: 400 });
        }
        fields.heroSubtitle = subtitle.value;
      }

      if (hero.ctaText !== undefined) {
        const cta = parseHeroText(hero.ctaText, "Текст кнопки", 40, true);
        if (!cta.ok) {
          return NextResponse.json({ error: cta.error }, { status: 400 });
        }
        fields.heroCtaText = cta.value;
      }
    }

    // banners: полный список + настройки показа
    if (raw.banners !== undefined) {
      if (
        typeof raw.banners !== "object" ||
        raw.banners === null ||
        Array.isArray(raw.banners)
      ) {
        return NextResponse.json(
          { error: "Поле banners должно быть объектом" },
          { status: 400 }
        );
      }
      const banners = raw.banners as Record<string, unknown>;
      const itemsInput = banners.items;

      if (itemsInput !== undefined) {
        if (!Array.isArray(itemsInput)) {
          return NextResponse.json(
            { error: "Поле banners.items должно быть массивом" },
            { status: 400 }
          );
        }
        if (itemsInput.length === 0) {
          return NextResponse.json(
            { error: "Добавьте хотя бы один баннер" },
            { status: 400 }
          );
        }
        if (itemsInput.length > MAX_HERO_BANNERS) {
          return NextResponse.json(
            { error: `Не больше ${MAX_HERO_BANNERS} баннеров` },
            { status: 400 }
          );
        }

        const parsed: HeroBanner[] = [];
        const usedIds = new Set<string>();

        for (const [index, item] of itemsInput.entries()) {
          const prefix = `Баннер №${index + 1}`;
          if (typeof item !== "object" || item === null || Array.isArray(item)) {
            return NextResponse.json(
              { error: `${prefix} должен быть объектом` },
              { status: 400 }
            );
          }
          const record = item as Record<string, unknown>;

          // id: необязателен; при отсутствии/дубле генерируем новый
          const baseId =
            typeof record.id === "string" && record.id.trim()
              ? record.id.trim().slice(0, 64)
              : `hero-${index + 1}-${randomUUID().slice(0, 8)}`;
          let id = baseId;
          let suffix = 2;
          while (usedIds.has(id)) {
            id = `${baseId.slice(0, 55)}-${suffix}`;
            suffix += 1;
          }
          usedIds.add(id);

          const image = await parseHeroImage(record.image);
          if (!image.ok) {
            return NextResponse.json(
              { error: `${prefix}: ${image.error}` },
              { status: 400 }
            );
          }

          const kicker = parseHeroText(
            record.kicker ?? "",
            "Надзаголовок баннера",
            60,
            false
          );
          if (!kicker.ok) {
            return NextResponse.json(
              { error: `${prefix}: ${kicker.error}` },
              { status: 400 }
            );
          }

          const title = parseHeroText(record.title, "Заголовок баннера", 140, true);
          if (!title.ok) {
            return NextResponse.json(
              { error: `${prefix}: ${title.error}` },
              { status: 400 }
            );
          }

          const subtitle = parseHeroText(
            record.subtitle ?? "",
            "Подзаголовок баннера",
            220,
            false
          );
          if (!subtitle.ok) {
            return NextResponse.json(
              { error: `${prefix}: ${subtitle.error}` },
              { status: 400 }
            );
          }

          const cta = parseHeroText(
            record.ctaText ?? "",
            "Текст кнопки",
            40,
            false
          );
          if (!cta.ok) {
            return NextResponse.json(
              { error: `${prefix}: ${cta.error}` },
              { status: 400 }
            );
          }

          // Оформление: опциональные поля со значениями из фиксированных списков
          const styleChecks: {
            key: keyof BannerStyle;
            value: unknown;
            allowed: readonly string[];
            error: string;
          }[] = [
            {
              key: "textVertical",
              value: record.textVertical,
              allowed: BANNER_TEXT_VERTICALS,
              error: "Положение текста должно быть «top», «center» или «bottom»",
            },
            {
              key: "textAlign",
              value: record.textAlign,
              allowed: BANNER_TEXT_ALIGNS,
              error: "Выравнивание текста должно быть «left», «center» или «right»",
            },
            {
              key: "textScale",
              value: record.textScale,
              allowed: BANNER_TEXT_SCALES,
              error: "Размер текста должен быть «normal» или «large»",
            },
            {
              key: "textTone",
              value: record.textTone,
              allowed: BANNER_TEXT_TONES,
              error: "Цвет текста должен быть «light» или «dark»",
            },
            {
              key: "buttonPlacement",
              value: record.buttonPlacement,
              allowed: BANNER_BUTTON_PLACEMENTS,
              error: "Положение кнопки должно быть «under», «bottom-left» или «bottom-right»",
            },
            {
              key: "animate",
              value: record.animate,
              allowed: BANNER_ANIMATIONS,
              error: "Анимация постера должна быть «none», «zoom» или «pan»",
            },
          ];
          const style: Partial<BannerStyle> = {};
          for (const check of styleChecks) {
            if (check.value === undefined) continue;
            if (
              typeof check.value !== "string" ||
              !(check.allowed as readonly string[]).includes(check.value)
            ) {
              return NextResponse.json(
                { error: `${prefix}: ${check.error}` },
                { status: 400 }
              );
            }
            (style as Record<keyof BannerStyle, unknown>)[check.key] = check.value;
          }

          // Переход по клику: жёсткая проверка (тип + существование товара/категории/коллекции)
          const link = await parseBannerLink(record.link);
          if (!link.ok) {
            return NextResponse.json(
              { error: `${prefix}: ${link.error}` },
              { status: 400 }
            );
          }

          parsed.push({
            ...DEFAULT_BANNER_STYLE,
            ...style,
            id,
            image: image.value,
            kicker: kicker.value,
            title: title.value,
            subtitle: subtitle.value,
            ctaText: cta.value,
            link: link.value,
          });
        }

        // Массив — источник истины; legacy-поля синхронизируем с первым баннером
        fields.heroBanners = JSON.stringify(parsed);
        fields.heroImage = parsed[0].image;
        fields.heroKicker = parsed[0].kicker;
        fields.heroTitle = parsed[0].title;
        fields.heroSubtitle = parsed[0].subtitle;
        fields.heroCtaText = parsed[0].ctaText;
      }

      if (banners.visible !== undefined) {
        if (
          typeof banners.visible !== "number" ||
          !Number.isInteger(banners.visible) ||
          banners.visible < HERO_VISIBLE_MIN ||
          banners.visible > HERO_VISIBLE_MAX
        ) {
          return NextResponse.json(
            {
              error: `Количество видимых баннеров — целое число от ${HERO_VISIBLE_MIN} до ${HERO_VISIBLE_MAX}`,
            },
            { status: 400 }
          );
        }
        fields.heroVisible = banners.visible;
      }

      if (banners.interval !== undefined) {
        if (
          typeof banners.interval !== "number" ||
          !Number.isInteger(banners.interval) ||
          banners.interval < HERO_INTERVAL_MIN ||
          banners.interval > HERO_INTERVAL_MAX
        ) {
          return NextResponse.json(
            {
              error: `Скорость смены — целое число секунд от ${HERO_INTERVAL_MIN} до ${HERO_INTERVAL_MAX}`,
            },
            { status: 400 }
          );
        }
        fields.heroInterval = banners.interval;
      }
    }

    // brandBar: полный список брендов полосы (имя — значение справочника «Линейка»)
    if (raw.brandBar !== undefined) {
      if (
        typeof raw.brandBar !== "object" ||
        raw.brandBar === null ||
        Array.isArray(raw.brandBar)
      ) {
        return NextResponse.json(
          { error: "Поле brandBar должно быть объектом" },
          { status: 400 }
        );
      }
      const brandBar = raw.brandBar as Record<string, unknown>;
      const itemsInput = brandBar.items;

      if (itemsInput !== undefined) {
        if (!Array.isArray(itemsInput)) {
          return NextResponse.json(
            { error: "Поле brandBar.items должно быть массивом" },
            { status: 400 }
          );
        }
        if (itemsInput.length > MAX_BRAND_BAR_ITEMS) {
          return NextResponse.json(
            { error: `Не больше ${MAX_BRAND_BAR_ITEMS} брендов` },
            { status: 400 }
          );
        }

        const parsed: BrandBarItem[] = [];
        const usedIds = new Set<string>();
        const usedNames = new Set<string>();

        for (const [index, item] of itemsInput.entries()) {
          const prefix = `Бренд №${index + 1}`;
          if (typeof item !== "object" || item === null || Array.isArray(item)) {
            return NextResponse.json(
              { error: `${prefix} должен быть объектом` },
              { status: 400 }
            );
          }
          const record = item as Record<string, unknown>;

          const name = typeof record.name === "string" ? record.name.trim() : "";
          if (!name || name.length > 80) {
            return NextResponse.json(
              { error: `${prefix}: имя бренда — непустая строка до 80 символов` },
              { status: 400 }
            );
          }
          // Имя — значение справочника «Линейка»: иначе бренд не связан с товарами
          const lineOption = await db.specOption.findFirst({
            where: { field: "productLine", value: name },
            select: { id: true },
          });
          if (!lineOption) {
            return NextResponse.json(
              { error: `${prefix}: значения «${name}» нет в справочнике «Линейка»` },
              { status: 400 }
            );
          }
          if (usedNames.has(name)) {
            return NextResponse.json(
              { error: `${prefix}: бренд «${name}» уже добавлен` },
              { status: 400 }
            );
          }
          usedNames.add(name);

          let logo = "";
          if (record.logo !== undefined && record.logo !== null && record.logo !== "") {
            if (typeof record.logo !== "string" || !BRAND_LOGO_PATTERN.test(record.logo)) {
              return NextResponse.json(
                { error: `${prefix}: логотип должен быть «/images/brands/<файл>»` },
                { status: 400 }
              );
            }
            if (!(await brandLogoExists(record.logo))) {
              return NextResponse.json(
                { error: `${prefix}: файл логотипа не найден` },
                { status: 400 }
              );
            }
            logo = record.logo;
          }

          // Ссылка: отсутствует → фильтр по линейке; типы — строгая проверка
          const linkInput = record.link;
          let link: BrandBarItem["link"];
          if (linkInput === undefined || linkInput === null) {
            link = { type: "line", line: name };
          } else if (typeof linkInput !== "object" || Array.isArray(linkInput)) {
            return NextResponse.json(
              { error: `${prefix}: ссылка должна быть объектом` },
              { status: 400 }
            );
          } else {
            const linkRecord = linkInput as Record<string, unknown>;
            if (linkRecord.type === "line") {
              const line =
                typeof linkRecord.line === "string" && linkRecord.line.trim()
                  ? linkRecord.line.trim().slice(0, 80)
                  : name;
              link = { type: "line", line };
            } else if (linkRecord.type === "category") {
              const slug = linkRecord.categorySlug;
              if (typeof slug !== "string" || !BANNER_LINK_SLUG_PATTERN.test(slug)) {
                return NextResponse.json(
                  { error: `${prefix}: выберите категорию для перехода` },
                  { status: 400 }
                );
              }
              const exists = await db.category.findUnique({ where: { slug }, select: { id: true } });
              if (!exists) {
                return NextResponse.json(
                  { error: `${prefix}: категория для перехода не найдена` },
                  { status: 400 }
                );
              }
              link = { type: "category", categorySlug: slug };
            } else if (linkRecord.type === "collection") {
              const slug = linkRecord.collectionSlug;
              if (typeof slug !== "string" || !BANNER_LINK_SLUG_PATTERN.test(slug)) {
                return NextResponse.json(
                  { error: `${prefix}: выберите коллекцию для перехода` },
                  { status: 400 }
                );
              }
              const exists = await db.collection.findUnique({ where: { slug }, select: { id: true } });
              if (!exists) {
                return NextResponse.json(
                  { error: `${prefix}: коллекция для перехода не найдена` },
                  { status: 400 }
                );
              }
              link = { type: "collection", collectionSlug: slug };
            } else {
              return NextResponse.json(
                { error: `${prefix}: тип ссылки должен быть «line», «category» или «collection»` },
                { status: 400 }
              );
            }
          }

          // id: необязателен; при отсутствии/дубле генерируем новый
          const baseId =
            typeof record.id === "string" && record.id.trim()
              ? record.id.trim().slice(0, 64)
              : `brand-${index + 1}-${randomUUID().slice(0, 8)}`;
          let id = baseId;
          let suffix = 2;
          while (usedIds.has(id)) {
            id = `${baseId.slice(0, 55)}-${suffix}`;
            suffix += 1;
          }
          usedIds.add(id);

          parsed.push({ id, name, logo, link, hidden: record.hidden === true });
        }

        fields.brandBar = JSON.stringify(parsed);
      }
    }

    const existing = await readSettings();

    // Старый клиент меняет только hero: сохраняем согласованность с полным
    // списком — обновляем первый баннер в JSON (остальные не трогаем).
    if (existing && fields.heroBanners === undefined) {
      const legacyChanged =
        fields.heroImage !== undefined ||
        fields.heroKicker !== undefined ||
        fields.heroTitle !== undefined ||
        fields.heroSubtitle !== undefined ||
        fields.heroCtaText !== undefined;
      if (legacyChanged) {
        const stored = parseStoredBanners(existing.heroBanners);
        if (stored.length > 0) {
          const first: HeroBanner = {
            ...stored[0],
            ...(fields.heroImage !== undefined ? { image: fields.heroImage } : {}),
            ...(fields.heroKicker !== undefined ? { kicker: fields.heroKicker } : {}),
            ...(fields.heroTitle !== undefined ? { title: fields.heroTitle } : {}),
            ...(fields.heroSubtitle !== undefined ? { subtitle: fields.heroSubtitle } : {}),
            ...(fields.heroCtaText !== undefined ? { ctaText: fields.heroCtaText } : {}),
          };
          fields.heroBanners = JSON.stringify([first, ...stored.slice(1)]);
        }
      }
    }

    // collectionRibbons: ленты коллекций на главной (порядок = порядок отображения)
    if (raw.collectionRibbons !== undefined) {
      if (
        typeof raw.collectionRibbons !== "object" ||
        raw.collectionRibbons === null ||
        Array.isArray(raw.collectionRibbons)
      ) {
        return NextResponse.json(
          { error: "Поле collectionRibbons должно быть объектом" },
          { status: 400 }
        );
      }
      const ribbons = raw.collectionRibbons as Record<string, unknown>;
      const itemsInput = ribbons.items;

      if (itemsInput !== undefined) {
        if (!Array.isArray(itemsInput)) {
          return NextResponse.json(
            { error: "Поле collectionRibbons.items должно быть массивом" },
            { status: 400 }
          );
        }
        if (itemsInput.length > MAX_COLLECTION_RIBBONS) {
          return NextResponse.json(
            { error: `Не более ${MAX_COLLECTION_RIBBONS} лент коллекций` },
            { status: 400 }
          );
        }

        const parsedItems: CollectionRibbonItem[] = [];
        const usedIds = new Set<string>();
        const usedNames = new Set<string>();

        for (const [index, item] of itemsInput.entries()) {
          const prefix = `Лента №${index + 1}`;
          if (typeof item !== "object" || item === null || Array.isArray(item)) {
            return NextResponse.json(
              { error: `${prefix} должна быть объектом` },
              { status: 400 }
            );
          }
          const record = item as Record<string, unknown>;

          const slug = record.collectionSlug;
          if (typeof slug !== "string" || !BANNER_LINK_SLUG_PATTERN.test(slug)) {
            return NextResponse.json(
              { error: `${prefix}: выберите коллекцию` },
              { status: 400 }
            );
          }
          const collection = await db.collection.findUnique({
            where: { slug },
            select: { id: true },
          });
          if (!collection) {
            return NextResponse.json(
              { error: `${prefix}: коллекция не найдена` },
              { status: 400 }
            );
          }

          const image = await parseHeroImage(record.image);
          if (!image.ok) {
            return NextResponse.json(
              { error: `${prefix}: ${image.error}` },
              { status: 400 }
            );
          }

          const baseId =
            typeof record.id === "string" && record.id.trim()
              ? record.id.trim().slice(0, 64)
              : `ribbon-${index + 1}-${randomUUID().slice(0, 8)}`;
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
              : slug;
          if (usedNames.has(name.toLowerCase())) {
            return NextResponse.json(
              { error: `${prefix}: имя ленты должно быть уникальным` },
              { status: 400 }
            );
          }
          usedNames.add(name.toLowerCase());

          const createdAt =
            typeof record.createdAt === "string" && !Number.isNaN(Date.parse(record.createdAt))
              ? new Date(record.createdAt).toISOString()
              : new Date().toISOString();

          parsedItems.push({
            id,
            name,
            createdAt,
            collectionSlug: slug,
            image: image.value,
            hidden: record.hidden === true,
          });
        }

        fields.collectionRibbons = JSON.stringify(parsedItems);
      }
    }

    // homeTemplate: порядок блоков главной; ленты ссылаются на настроенные
    // collectionRibbons (имя и картинка живут во вкладке «Коллекции»).
    if (raw.homeTemplate !== undefined) {
      if (
        typeof raw.homeTemplate !== "object" ||
        raw.homeTemplate === null ||
        Array.isArray(raw.homeTemplate)
      ) {
        return NextResponse.json(
          { error: "Поле homeTemplate должно быть объектом" },
          { status: 400 }
        );
      }
      const template = raw.homeTemplate as Record<string, unknown>;
      const itemsInput = template.items;

      if (itemsInput !== undefined) {
        if (!Array.isArray(itemsInput)) {
          return NextResponse.json(
            { error: "Поле homeTemplate.items должно быть массивом" },
            { status: 400 }
          );
        }
        if (itemsInput.length > MAX_HOME_BLOCKS) {
          return NextResponse.json(
            { error: `Не более ${MAX_HOME_BLOCKS} блоков в шаблоне` },
            { status: 400 }
          );
        }

        const ribbonSlugs = new Set(
          parseStoredCollectionRibbons(
            fields.collectionRibbons ?? existing?.collectionRibbons ?? "[]"
          ).map((ribbon) => ribbon.collectionSlug)
        );
        const parsedItems: HomeBlock[] = [];
        const usedIds = new Set<string>();

        for (const [index, item] of itemsInput.entries()) {
          const prefix = `Блок №${index + 1}`;
          if (typeof item !== "object" || item === null || Array.isArray(item)) {
            return NextResponse.json(
              { error: `${prefix} должен быть объектом` },
              { status: 400 }
            );
          }
          const record = item as Record<string, unknown>;
          const type = record.type;
          if (typeof type !== "string" || !(HOME_BLOCK_TYPES as readonly string[]).includes(type)) {
            return NextResponse.json(
              { error: `${prefix}: неизвестный тип блока` },
              { status: 400 }
            );
          }

          let collectionSlug: string | undefined;
          if (type === "ribbon") {
            const slug = record.collectionSlug;
            if (typeof slug !== "string" || !BANNER_LINK_SLUG_PATTERN.test(slug)) {
              return NextResponse.json(
                { error: `${prefix}: выберите коллекцию ленты` },
                { status: 400 }
              );
            }
            if (!ribbonSlugs.has(slug)) {
              return NextResponse.json(
                { error: `${prefix}: лента этой коллекции не настроена в «Коллекциях»` },
                { status: 400 }
              );
            }
            collectionSlug = slug;
          }

          const baseId =
            typeof record.id === "string" && record.id.trim()
              ? record.id.trim().slice(0, 64)
              : `${type}-${index + 1}-${randomUUID().slice(0, 8)}`;
          let id = baseId;
          let suffix = 2;
          while (usedIds.has(id)) {
            id = `${baseId.slice(0, 55)}-${suffix}`;
            suffix += 1;
          }
          usedIds.add(id);

          parsedItems.push({
            id,
            type: type as HomeBlock["type"],
            ...(collectionSlug ? { collectionSlug } : {}),
          });
        }

        fields.homeTemplate = JSON.stringify(parsedItems);
      }
    }
    // productFormTemplates: наборы полей формы товара и привязка к брендам.
    // Принимается весь объект целиком (редактор присылает оба ключа).
    if (raw.productFormTemplates !== undefined) {
      if (
        typeof raw.productFormTemplates !== "object" ||
        raw.productFormTemplates === null ||
        Array.isArray(raw.productFormTemplates)
      ) {
        return NextResponse.json(
          { error: "Поле productFormTemplates должно быть объектом" },
          { status: 400 }
        );
      }
      const source = raw.productFormTemplates as Record<string, unknown>;
      if (
        !Array.isArray(source.templates) ||
        typeof source.brandTemplates !== "object" ||
        source.brandTemplates === null ||
        Array.isArray(source.brandTemplates)
      ) {
        return NextResponse.json(
          { error: "Ожидается { templates: [...], brandTemplates: {...} }" },
          { status: 400 }
        );
      }
      if (source.templates.length > MAX_PRODUCT_FORM_TEMPLATES) {
        return NextResponse.json(
          { error: `Не более ${MAX_PRODUCT_FORM_TEMPLATES} шаблонов формы` },
          { status: 400 }
        );
      }

      const knownFields = new Set(Object.keys(SPEC_LABELS));
      const parsedTemplates: ProductFormTemplate[] = [];
      const usedIds = new Set<string>();

      for (const [index, entry] of source.templates.entries()) {
        const prefix = `Шаблон №${index + 1}`;
        if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
          return NextResponse.json(
            { error: `${prefix} должен быть объектом` },
            { status: 400 }
          );
        }
        const record = entry as Record<string, unknown>;
        const name = typeof record.name === "string" ? record.name.trim() : "";
        if (name.length === 0 || name.length > 60) {
          return NextResponse.json(
            { error: `${prefix}: имя обязательно (до 60 символов)` },
            { status: 400 }
          );
        }

        const baseId =
          typeof record.id === "string" && record.id.trim()
            ? record.id.trim().slice(0, 64)
            : `template-${index + 1}-${randomUUID().slice(0, 8)}`;
        let id = baseId;
        let suffix = 2;
        while (usedIds.has(id)) {
          id = `${baseId.slice(0, 55)}-${suffix}`;
          suffix += 1;
        }
        usedIds.add(id);

        if (!Array.isArray(record.fields)) {
          return NextResponse.json(
            { error: `${prefix}: fields должен быть массивом` },
            { status: 400 }
          );
        }
        const fieldsList: string[] = [];
        for (const field of record.fields) {
          if (typeof field !== "string" || !knownFields.has(field)) {
            return NextResponse.json(
              { error: `${prefix}: неизвестное поле формы` },
              { status: 400 }
            );
          }
          if (!fieldsList.includes(field)) fieldsList.push(field);
        }

        parsedTemplates.push({ id, name: name.slice(0, 60), fields: fieldsList });
      }

      const brandTemplates: Record<string, string> = {};
      for (const [brand, templateId] of Object.entries(
        source.brandTemplates as Record<string, unknown>
      )) {
        if (typeof templateId !== "string" || !usedIds.has(templateId)) {
          return NextResponse.json(
            { error: "Привязка бренда должна ссылаться на существующий шаблон" },
            { status: 400 }
          );
        }
        const key = brand.trim().slice(0, 80);
        if (key) brandTemplates[key] = templateId;
      }

      fields.productFormTemplates = JSON.stringify({
        templates: parsedTemplates,
        brandTemplates,
      });
    }

    // shipperSurcharge: надбавка за шиппер (транспортную коробку), ₽ за единицу
    if (raw.shipperSurcharge !== undefined) {
      if (
        typeof raw.shipperSurcharge !== "number" ||
        !Number.isInteger(raw.shipperSurcharge) ||
        raw.shipperSurcharge < 0 ||
        raw.shipperSurcharge > 100_000
      ) {
        return NextResponse.json(
          { error: "Надбавка за шиппер должна быть целым числом от 0 до 100000" },
          { status: 400 }
        );
      }
      fields.shipperSurcharge = raw.shipperSurcharge;
    }

    // Upsert singleton-строки id=1 (create - с дефолтами + переданные значения)
    const settings =
      existing === null
        ? await createSettings(fields)
        : Object.keys(fields).length > 0
          ? await updateSettings(fields)
          : existing;

    return NextResponse.json(toSettingsResponse(settings));
  } catch (error) {
    console.error("PUT /api/settings:", error);
    return NextResponse.json({ error: "Внутренняя ошибка сервера" }, { status: 500 });
  }
}
