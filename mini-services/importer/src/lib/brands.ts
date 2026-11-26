/**
 * Реестр брендов кукол (этап 9).
 *
 * Единый источник правды для:
 *  - защиты названий от перевода (шаблон переводчика берёт en + aliases);
 *  - витринного RU-имени бренда (brand → RU, brandOriginal → EN);
 *  - решения «добавляемая кукла входит в ассортимент Mattel?» — от него
 *    зависит фолбек картинок/описания на mattel.com.
 *
 * Список покрывает кукольный ассортимент; неполный реестр — не ошибка:
 * неизвестный бренд помечается known: false и попадает в админку на проверку.
 */

export interface BrandRecord {
  /** Каноничное английское название — хранится в Product.brandOriginal */
  en: string;
  /** Русское витринное имя — Product.brand после перевода */
  ru: string;
  /** Варианты написания у источников (нижний регистр, без пунктуации) */
  aliases: string[];
  /** Бренд входит в ассортимент Mattel (фолбек mattel.com) */
  mattel: boolean;
}

const brand = (en: string, ru: string, aliases: string[], mattel: boolean): BrandRecord => ({
  en,
  ru,
  aliases,
  mattel,
});

export const BRANDS: readonly BrandRecord[] = [
  // --- Ассортимент Mattel (фолбек mattel.com) ---
  brand("Barbie", "Барби", ["barbie", "barbie doll", "barbie dolls"], true),
  brand("Fisher-Price", "Фишер-Прайс", ["fisher price", "fisher-price", "fisherprice"], true),
  brand("Polly Pocket", "Полли Покет", ["polly pocket", "pollypocket"], true),
  brand("Monster High", "Монстер Хай", ["monster high", "monsterhigh"], true),
  brand("Ever After High", "Эвер Афтер Хай", ["ever after high"], true),
  brand("Enchantimals", "Энчантималс", ["enchantimals"], true),
  brand("American Girl", "Американ Гёрл", ["american girl", "americangirl"], true),
  brand("Disney Princess", "Принцессы Disney", ["disney princess", "disney princesses"], true),
  brand("Disney Frozen", "Холодное сердце", ["disney frozen", "frozen", "frozen doll"], true),
  brand("Hot Wheels", "Хот Вилс", ["hot wheels", "hotwheels"], true),
  brand("Wicked", "Злая", ["wicked", "wicked dolls"], true),
  brand("Mattel", "Маттел", ["mattel"], true),

  // --- Прочие кукольные бренды ---
  brand("LOL Surprise", "ЛОЛ Сюрприз", ["lol surprise", "l.o.l. surprise", "lol dolls", "mga"], false),
  brand("Rainbow High", "Радужные девчонки", ["rainbow high", "rainbowhigh"], false),
  brand("Bratz", "Братц", ["bratz"], false),
  brand("Baby Born", "Беби Борн", ["baby born", "babyborn", "zapf creation"], false),
  brand("Baby Annabell", "Беби Анабель", ["baby annabell", "annabell"], false),
  brand("Our Generation", "Аващее Всё", ["our generation", "ourgeneration"], false),
  brand("Glitter Girls", "Глиттер Гёрлз", ["glitter girls"], false),
  brand("Hasbro", "Хасбро", ["hasbro"], false),
  brand("Disney", "Disney", ["disney", "walt disney"], false),
  brand("Moxie Girlz", "Мокси", ["moxie girlz", "moxie"], false),
  brand("Cabbage Patch Kids", "Каббедж Патч Кидс", ["cabbage patch kids", "cabbage patch"], false),
  brand("LUVABELLA", "Лувабелла", ["luvabella", "luvabeast"], false),
  brand("КуклаМаркет", "КуклаМаркет", ["kuklamarket"], false),
];

const normalizeForMatch = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[.,'’`!]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** Нормализованное имя → запись реестра (алиасы + каноничное имя + RU) */
const BY_NAME = new Map<string, BrandRecord>();
for (const record of BRANDS) {
  BY_NAME.set(normalizeForMatch(record.en), record);
  BY_NAME.set(normalizeForMatch(record.ru), record);
  for (const alias of record.aliases) {
    BY_NAME.set(normalizeForMatch(alias), record);
  }
}

export interface ResolvedBrand {
  /** Каноничное EN-имя (Product.brandOriginal); для неизвестного — исходная строка */
  en: string;
  /** RU-имя из реестра; для неизвестного бренда — null (заполнит админ) */
  ru: string | null;
  /** Входит в ассортимент Mattel */
  mattel: boolean;
  /** Бренд найден в реестре */
  known: boolean;
}

/**
 * Разыскивает бренд по строке из источника: точное совпадение с каноничным
 * именем или алиасом (регистр и пунктуация не важны). Не находит —
 * возвращает исходную строку как en с known: false.
 */
export function resolveBrand(rawBrand: string | undefined | null): ResolvedBrand {
  const trimmed = (rawBrand ?? "").trim();
  if (trimmed === "") {
    return { en: "", ru: null, mattel: false, known: false };
  }

  const direct = BY_NAME.get(normalizeForMatch(trimmed));
  if (direct) {
    return { en: direct.en, ru: direct.ru, mattel: direct.mattel, known: true };
  }

  // Бренды часто пишут с «дополнением» («Barbie Dolls», «Mattel Barbie»):
  // ищем запись, чьё имя целиком содержится в строке (самое длинное)
  let best: BrandRecord | null = null;
  for (const record of BRANDS) {
    const needle = normalizeForMatch(record.en);
    if (needle.length >= 3 && normalizeForMatch(trimmed).includes(needle)) {
      if (best === null || needle.length > normalizeForMatch(best.en).length) {
        best = record;
      }
    }
  }

  if (best) {
    return { en: best.en, ru: best.ru, mattel: best.mattel, known: true };
  }

  return { en: trimmed, ru: null, mattel: false, known: false };
}

/** Быстрая проверка «это Mattel-бренд?» для фолбека mattel.com. */
export function isMattelBrand(rawBrand: string | undefined | null): boolean {
  return resolveBrand(rawBrand).mattel;
}
