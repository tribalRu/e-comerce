// Разбор журнала голосового поиска (строки [voice-search] из /api/products)
// и сводка промахов для пополнения словаря хотвордов (bun run voice:misses).
// Чистые функции без запросов к БД — используются CLI-скриптом и тестами.

export interface VoiceSearchEntry {
  query: string;
  /** Число найденных товаров; 0 — промах. */
  results: number;
}

export interface VoiceMissItem {
  query: string;
  count: number;
}

export interface VoiceMissesSummary {
  /** Всего голосовых поисков за период. */
  total: number;
  /** Сколько из них нашли хотя бы один товар. */
  found: number;
  /** Всего промахов (results === 0), с повторами. */
  missesTotal: number;
  /** Уникальные промахи, по убыванию частоты. */
  misses: VoiceMissItem[];
}

const VOICE_SEARCH_MARKER = "[voice-search]";
const MAX_CANDIDATE_LENGTH = 60;
const MAX_CANDIDATE_WORDS = 6;

/** Строка журнала вида `... [voice-search] {"query":"…","results":N}` → запись. */
export function parseVoiceSearchLine(line: string): VoiceSearchEntry | null {
  const markerIndex = line.indexOf(VOICE_SEARCH_MARKER);
  if (markerIndex < 0) return null;
  const raw = line.slice(markerIndex + VOICE_SEARCH_MARKER.length).trim();
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const record = data as Record<string, unknown>;
  const query = typeof record.query === "string" ? record.query.replace(/\s+/g, " ").trim() : "";
  const results = record.results;
  if (!query || typeof results !== "number" || !Number.isFinite(results) || results < 0) {
    return null;
  }
  return { query, results };
}

export function collectVoiceSearches(lines: Iterable<string>): VoiceSearchEntry[] {
  const entries: VoiceSearchEntry[] = [];
  for (const line of lines) {
    const entry = parseVoiceSearchLine(line);
    if (entry) entries.push(entry);
  }
  return entries;
}

export function summarizeVoiceMisses(
  entries: VoiceSearchEntry[],
  options: { top?: number } = {},
): VoiceMissesSummary {
  const top = Math.max(0, options.top ?? 50);
  const counts = new Map<string, VoiceMissItem>();
  let missesTotal = 0;
  for (const entry of entries) {
    if (entry.results > 0) continue;
    missesTotal += 1;
    const key = entry.query.toLowerCase();
    const existing = counts.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      counts.set(key, { query: entry.query, count: 1 });
    }
  }
  const misses = [...counts.values()]
    .sort((a, b) => b.count - a.count || a.query.localeCompare(b.query, "ru"))
    .slice(0, top);
  return {
    total: entries.length,
    found: entries.length - missesTotal,
    missesTotal,
    misses,
  };
}

/** Годится ли распознанная фраза в хотворды: 3–60 символов, до 6 слов. */
export function isVoiceMissCandidate(query: string): boolean {
  const trimmed = query.trim();
  if (trimmed.length < 3 || trimmed.length > MAX_CANDIDATE_LENGTH) return false;
  const words = trimmed.split(/\s+/).filter(Boolean);
  return words.length >= 1 && words.length <= MAX_CANDIDATE_WORDS;
}

export function formatVoiceMissesReport(
  summary: VoiceMissesSummary,
  meta: { days: number; generatedAt?: Date; appended?: string[] },
): string {
  const generatedAt = meta.generatedAt ?? new Date();
  const lines: string[] = [];
  lines.push(`# Голосовой поиск — отчёт за ${meta.days} дн. (${generatedAt.toLocaleString("ru-RU")})`);
  lines.push("");
  lines.push(
    `Всего запросов: ${summary.total} · с результатами: ${summary.found} · без результатов: ${summary.missesTotal}`,
  );
  lines.push("");
  if (summary.misses.length === 0) {
    lines.push("Промахов нет.");
  } else {
    lines.push("Промахи (results: 0), по убыванию частоты:");
    for (const item of summary.misses) {
      lines.push(`  ${item.count}×  ${item.query}`);
    }
  }
  if (meta.appended && meta.appended.length > 0) {
    lines.push("");
    lines.push(`Добавлено в context-extra.txt (${meta.appended.length}):`);
    for (const phrase of meta.appended) lines.push(`  ${phrase}`);
  }
  return `${lines.join("\n")}\n`;
}
