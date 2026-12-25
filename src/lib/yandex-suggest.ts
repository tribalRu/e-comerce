// Подсказки адреса из Яндекс Геосаджеста (suggest-maps.yandex.ru/v1/suggest).
//
// Нужен форме адреса ЛК: поля города и улицы предлагают варианты при вводе.
// Ключ YANDEX_SUGGEST_API_KEY обязателен; без него функция возвращает пустой
// список - поле просто работает как обычный ввод. Индекс саджест не отдаёт:
// его добирает геокодер через lookupAddress при выборе подсказки.

const SUGGEST_URL = "https://suggest-maps.yandex.ru/v1/suggest";

interface SuggestResponse {
  results?: {
    title?: { text?: string };
    address?: { formatted_address?: string };
  }[];
}

/** Список готовых строк адреса (пустой, если ключа нет или сервис недоступен). */
export async function fetchAddressSuggestions(query: string): Promise<string[]> {
  const key = process.env.YANDEX_SUGGEST_API_KEY ?? "";
  if (!key) return [];
  const url = new URL(SUGGEST_URL);
  url.searchParams.set("apikey", key);
  url.searchParams.set("text", query.slice(0, 200));
  url.searchParams.set("results", "5"); // максимум по доке - 10
  url.searchParams.set("lang", "ru");
  url.searchParams.set("countries", "ru");
  url.searchParams.set("print_address", "1");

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
    const items = Array.isArray(data.results) ? data.results : [];
    return items
      .map((item) => item.address?.formatted_address ?? item.title?.text ?? "")
      .filter((address) => address.length > 0)
      .slice(0, 5);
  } catch (error) {
    // Подсказки необязательны: сбой сети не должен ломать форму
    console.error("Yandex Suggest:", error);
    return [];
  }
}
