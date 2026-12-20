// Поиск по названию товара в аналитике: подстрока без учёта регистра,
// несколько слов - каждое должно встречаться, порядок не важен.

/** Слова запроса в нижнем регистре (пустые отбрасываются). */
export function queryWords(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

/** Совпадает ли название с запросом (пустой запрос - совпадает всё). */
export function matchesQuery(name: string, query: string): boolean {
  const words = queryWords(query);
  if (words.length === 0) return true;
  const haystack = name.toLowerCase();
  return words.every((word) => haystack.includes(word));
}
