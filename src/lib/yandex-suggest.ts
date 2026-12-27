// Подсказки адреса из Яндекс Геосаджеста (suggest-maps.yandex.ru/v1/suggest).
//
// Нужен форме адреса ЛК: поля города и улицы предлагают варианты при вводе.
// Ключ YANDEX_SUGGEST_API_KEY обязателен; без него функция возвращает пустой
// список - поле просто работает как обычный ввод. Индекс саджест не отдаёт:
// его добирает геокодер через lookupAddress при выборе подсказки.
//
// Справочник сроков в админке orders просит через внутренний API отдельные
// подсказки области (province) и города (locality).

const SUGGEST_URL = "https://suggest-maps.yandex.ru/v1/suggest";

interface SuggestResponse {
  results?: {
    title?: { text?: string };
    address?: { formatted_address?: string };
  }[];
}

type SuggestResult = NonNullable<SuggestResponse["results"]>[number];

async function requestSuggestions(params: Record<string, string>): Promise<SuggestResult[]> {
  const key = process.env.YANDEX_SUGGEST_API_KEY ?? "";
  if (!key) return [];
  const url = new URL(SUGGEST_URL);
  url.searchParams.set("apikey", key);
  url.searchParams.set("results", "5"); // максимум по доке - 10
  url.searchParams.set("lang", "ru");
  url.searchParams.set("countries", "ru");
  url.searchParams.set("print_address", "1");
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);

  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    });
    if (!response.ok) {
      console.error(`Yandex Suggest: HTTP ${response.status}`);
      return [];
    }
    const data = (await response.json()) as SuggestResponse;
    return Array.isArray(data.results) ? data.results : [];
  } catch (error) {
    // Подсказки необязательны: сбой сети не должен ломать форму
    console.error("Yandex Suggest:", error);
    return [];
  }
}

/** Список готовых строк адреса (пустой, если ключа нет или сервис недоступен). */
export async function fetchAddressSuggestions(query: string): Promise<string[]> {
  const items = await requestSuggestions({ text: query.slice(0, 200) });
  return items
    .map((item) => item.address?.formatted_address ?? item.title?.text ?? "")
    .filter((address) => address.length > 0)
    .slice(0, 5);
}

export type PlaceSuggestKind = "region" | "city";

/** Подсказки области (province) или города (locality) для справочника сроков. */
export async function fetchPlaceSuggestions(
  query: string,
  kind: PlaceSuggestKind,
): Promise<string[]> {
  const items = await requestSuggestions({
    text: query.slice(0, 200),
    types: kind === "region" ? "province" : "locality",
  });
  const names = items
    .map((item) => item.title?.text ?? item.address?.formatted_address ?? "")
    .filter((name) => name.length > 0 && !/федеральный округ/i.test(name));
  return [...new Set(names)].slice(0, 8);
}
