// In-memory rate limit чата поддержки: скользящее окно меток времени по ключу.
// Single-node (как и весь сайт на SQLite): при рестарте процесса лимиты сбрасываются.

const buckets = new Map<string, number[]>();

/**
 * Пропускает запрос, если в окне windowMs по ключу меньше limit запросов.
 * now (мс) передаётся тестами; по умолчанию — текущее время.
 */
export function allowSupportRequest(
  key: string,
  limit: number,
  windowMs: number,
  now: number = Date.now(),
): boolean {
  const recent = (buckets.get(key) ?? []).filter((time) => now - time < windowMs);
  if (recent.length >= limit) {
    if (recent.length === 0) buckets.delete(key);
    else buckets.set(key, recent);
    return false;
  }
  recent.push(now);
  buckets.set(key, recent);

  // Не даём карте расти бесконечно на долгоживущем процессе
  if (buckets.size > 5000) {
    for (const [bucketKey, times] of buckets) {
      if (times.every((time) => now - time >= windowMs)) {
        buckets.delete(bucketKey);
      }
    }
  }
  return true;
}

/** Сброс всех счётчиков (тесты). */
export function resetSupportRateLimits(): void {
  buckets.clear();
}
