/**
 * Матчинг товаров с кандидатами youloveit/mattel (этап 9).
 *
 * Запрос и заголовок статьи нормализуются в множества токенов; score —
 * взвешенная сумма пересечения токенов и совпадения бренда. Порог
 * авто-принятия задаётся env IMAGE_AUTO_MATCH_THRESHOLD (0..1).
 */

import { resolveBrand } from "./brands";
import { env } from "./env";

const MIN_TOKEN_LENGTH = 3;

/** Слова, которые не различают товары (везде одинаковые) */
const STOP_TOKENS = new Set([
  "doll",
  "dolls",
  "toy",
  "toys",
  "doll",
  "кукла",
  "куклы",
  "игрушка",
  "набор",
  "new",
  "the",
  "and",
  "for",
  "with",
  "from",
  "2024",
  "2025",
  "2026",
  "2027",
]);

export interface MatchSubject {
  /** Название товара из источника (EN) */
  name: string;
  /** Бренд (EN); используется и как бонус, и как фильтр стоп-слов */
  brand?: string | null;
  /** Персонаж/линейка из характеристик, если есть */
  character?: string | null;
}

export interface MatchCandidate {
  /** Заголовок статьи-кандидата */
  title: string;
  /** Страница кандидата */
  url: string;
}

const normalizeText = (text: string): string =>
  text
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

function tokenize(text: string, stopTokens: Set<string>): Set<string> {
  const tokens = new Set<string>();
  for (const token of normalizeText(text).split(" ")) {
    if (token.length < MIN_TOKEN_LENGTH) continue;
    if (stopTokens.has(token)) continue;
    tokens.add(token);
  }
  return tokens;
}

/**
 * Оценивает совпадение кандидата с товаром: 0..1.
 *
 * score = 0.65 × доля токенов товара в заголовке + 0.35 × (бренд в заголовке).
 * Товар без бренда оценивается только по токенам.
 */
export function scoreCandidate(subject: MatchSubject, candidate: MatchCandidate): number {
  const titleTokens = tokenize(candidate.title, STOP_TOKENS);

  const brand = subject.brand ?? null;
  const resolved = resolveBrand(brand);
  // Каноничное и RU-имя бренда тоже стоп-слова для токенов товара: «Barbie
  // Dreamtop Doll» без бренда остаётся с токеном dreamtop
  const brandStop = new Set(STOP_TOKENS);
  if (brand) {
    for (const token of tokenize(brand, new Set())) brandStop.add(token);
    for (const token of tokenize(resolved.en, new Set())) brandStop.add(token);
  }

  const subjectTokens = tokenize(`${subject.name} ${subject.character ?? ""}`, brandStop);
  const meaningfulTokens = tokenize(subject.name, brandStop);

  if (meaningfulTokens.size === 0 && subjectTokens.size === 0) return 0;

  const referenceTokens = subjectTokens.size > 0 ? subjectTokens : meaningfulTokens;
  let overlap = 0;
  for (const token of referenceTokens) {
    if (titleTokens.has(token)) overlap += 1;
  }
  const overlapRatio = overlap / referenceTokens.size;

  const titleNormalized = normalizeText(candidate.title);
  let brandMatch = 0;
  if (brand) {
    if (titleNormalized.includes(normalizeText(brand))) brandMatch = 1;
    else if (resolved.known && titleNormalized.includes(normalizeText(resolved.en))) brandMatch = 1;
  }

  const score = 0.65 * overlapRatio + 0.35 * brandMatch;
  return Math.round(score * 100) / 100;
}

export interface ScoredCandidate<T> {
  candidate: T;
  score: number;
}

/** Оценивает список кандидатов и сортирует по убыванию score. */
export function rankCandidates<T extends MatchCandidate>(
  subject: MatchSubject,
  candidates: T[],
): ScoredCandidate<T>[] {
  return candidates
    .map((candidate) => ({ candidate, score: scoreCandidate(subject, candidate) }))
    .sort((a, b) => b.score - a.score);
}

/** Порог авто-принятия: score, начиная с которого кандидат становится фото товара. */
export function autoMatchThreshold(): number {
  const raw = env.IMAGE_AUTO_MATCH_THRESHOLD;
  const value = typeof raw === "number" && Number.isFinite(raw) ? raw : 0.55;
  return Math.min(1, Math.max(0, value));
}
