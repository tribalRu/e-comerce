import type { PrismaClient } from "@prisma/client";

/**
 * Разовые настройки SQLite при инициализации клиента.
 *
 * WAL включается один раз на файл БД и переживает перезапуски процесса.
 * PRAGMA journal_mode возвращает строку, поэтому используется $queryRawUnsafe:
 * $executeRawUnsafe на таком запросе падает.
 *
 * busy_timeout через PRAGMA здесь не выставляется: Prisma для SQLite сама
 * ставит 5000 мс, а переопределяется параметром socket_timeout в DATABASE_URL
 * (значение в секундах, проверено: ?socket_timeout=7 → busy_timeout=7000).
 */
export function applySqlitePragmas(
  client: Pick<PrismaClient, "$queryRawUnsafe">,
): Promise<void> {
  return Promise.resolve(client.$queryRawUnsafe("PRAGMA journal_mode=WAL"))
    .then(() => undefined)
    .catch((error: unknown) => {
      // Не валим процесс из-за режима журнала: без WAL приложение работает.
      console.error("Не удалось включить WAL для SQLite:", error);
    });
}
