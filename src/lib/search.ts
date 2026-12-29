// Поиск по каталогу: RU/EN названия, частичное совпадение, опечатки,
// транслитерация и коды производителя/площадок (sourceCodes).

import { transliterateRuToEn } from "@/lib/translit";

const MAX_QUERY_LENGTH = 200;
const MAX_QUERY_TOKENS = 12;

function normalize(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^a-zа-я0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function compact(value: string): string {
  return value.replace(/[^a-zа-я0-9]+/g, "");
}

/** Расстояние Дамерау-Левенштейна (вставка/удаление/замена/перестановка). */
function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const rows: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = 0; i <= a.length; i += 1) rows[i][0] = i;
  for (let j = 0; j <= b.length; j += 1) rows[0][j] = j;

  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(
        rows[i - 1][j] + 1,
        rows[i][j - 1] + 1,
        rows[i - 1][j - 1] + cost,
      );
      if (
        i > 1 &&
        j > 1 &&
        a[i - 1] === b[j - 2] &&
        a[i - 2] === b[j - 1]
      ) {
        value = Math.min(value, rows[i - 2][j - 2] + 1);
      }
      rows[i][j] = value;
    }
  }
  return rows[a.length][b.length];
}

function allowedTypos(tokenLength: number): number {
  if (tokenLength < 4) return 0;
  if (tokenLength < 7) return 1;
  return 2;
}

function tokenMatches(queryToken: string, candidateToken: string): boolean {
  if (queryToken === candidateToken) return true;
  if (candidateToken.includes(queryToken)) return true;
  const max = allowedTypos(queryToken.length);
  if (max === 0) return false;
  return editDistance(queryToken, candidateToken, max) <= max;
}

function parseSearchTerms(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((term): term is string => typeof term === "string")
      : [];
  } catch {
    return [];
  }
}

function parseSourceCodes(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return [];
    }
    return Object.entries(parsed as Record<string, unknown>)
      .filter(([key]) => key.toLowerCase() !== "upc")
      .map(([, code]) => code)
      .filter((code): code is string => typeof code === "string" && code.trim() !== "");
  } catch {
    return [];
  }
}

export interface SearchableProduct {
  name: string;
  description: string;
  brand: string;
  brandOriginal?: string | null;
  sourceName?: string | null;
  searchTerms?: string | null;
  sourceCodes?: string | null;
}

export function buildFtsQuery(rawQuery: string): string | null {
  const query = normalize(rawQuery).slice(0, MAX_QUERY_LENGTH);
  if (query === "") return null;
  const tokens = [
    ...new Set(query.split(" ").slice(0, MAX_QUERY_TOKENS).filter(Boolean)),
  ];
  if (tokens.length === 0) return null;
  // Токены после normalize содержат только буквы/цифры, поэтому операторы
  // MATCH безопасны; пробел в FTS5 — неявное AND.
  return tokens.map((token) => `${token}*`).join(" ");
}

/** Проверяет, подходит ли товар под поисковый запрос. */
export function matchesProductSearch(
  product: SearchableProduct,
  rawQuery: string,
): boolean {
  const query = normalize(rawQuery).slice(0, MAX_QUERY_LENGTH);
  if (query === "") return rawQuery.trim() === "";

  const queryTokens = query.split(" ").slice(0, MAX_QUERY_TOKENS);
  const variants = queryTokens.map((token) => {
    const set = new Set([token]);
    if (/[а-я]/.test(token)) set.add(transliterateRuToEn(token));
    return [...set];
  });

  const text = normalize(
    [
      product.name,
      product.description,
      product.brand,
      product.brandOriginal ?? "",
      product.sourceName ?? "",
      ...parseSearchTerms(product.searchTerms ?? ""),
    ].join(" "),
  );
  const candidateTokens = text.split(" ").filter(Boolean);
  const codes = parseSourceCodes(product.sourceCodes ?? "")
    .map((code) => compact(normalize(code)))
    .filter((code) => code.length >= 2);

  return variants.every((tokenVariants) => {
    const queryCodes = tokenVariants.map(compact).filter((token) => token.length >= 2);
    if (
      queryCodes.some((codeQuery) =>
        codes.some(
          (code) => code === codeQuery || code.includes(codeQuery),
        ),
      )
    ) {
      return true;
    }
    return tokenVariants.some((queryToken) =>
      candidateTokens.some((candidate) => tokenMatches(queryToken, candidate)),
    );
  });
}
