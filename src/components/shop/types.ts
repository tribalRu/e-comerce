// Общие типы магазина «КуклаМаркет» (форматы соответствуют API из worklog.md)

export interface CategoryInfo {
  id: number;
  slug: string;
  name: string;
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
  createdAt?: string;
}

export interface CartItem {
  id: string;
  quantity: number;
  product: Product;
}

export interface CartState {
  cartId: string | null;
  items: CartItem[];
  count: number;
  subtotal: number;
}

export interface OrderInfo {
  id: string;
  number: string;
  total: number;
  itemsCount: number;
}

// Настройки сайта (GET/PUT /api/settings): переключатели функционала витрины
// и полноценный редактор hero-баннеров. Управляются в админ-панели /?admin=1.

export interface SiteFeatures {
  aiAssistant: boolean;
  voiceSearch: boolean;
  account: boolean;
  cart: boolean;
}

/** Вертикальное положение текстового блока на постере */
export type BannerTextVertical = "top" | "center" | "bottom";

/** Горизонтальное выравнивание текста на постере */
export type BannerTextAlign = "left" | "center";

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
  textAlign: ["left", "center"],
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
}

// Пока настройки не загрузились — считаем, что всё включено (текущее поведение)
export const DEFAULT_SITE_FEATURES: SiteFeatures = {
  aiAssistant: true,
  voiceSearch: true,
  account: true,
  cart: true,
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
