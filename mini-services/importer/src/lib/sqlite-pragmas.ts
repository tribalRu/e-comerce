import type { PrismaClient } from "../generated/prisma";

/**
 * Разовые настройки SQLite при инициализации клиента.
 *
 * WAL включается один раз на файл БД и переживает перезапуски процесса.
 * PRAGMA journal_mode возвращает строку, поэтому используется $queryRawUnsafe:
 * $executeRawUnsafe на таком запросе падает.
 *
 * busy_timeout через PRAGMA здесь не выставляется: Prisma для SQLite сама
 * ставит 5000 мс, а переопределяется параметром socket_timeout в
 * IMPORTER_DATABASE_URL (значение в секундах). Для воркера в URL также
 * задан connection_limit=1 — одна запись за раз, без SQLITE_BUSY.
 */
export function applySqlitePragmas(
  client: Pick<PrismaClient, "$queryRawUnsafe">,
): Promise<void> {
  return Promise.resolve(client.$queryRawUnsafe("PRAGMA journal_mode=WAL"))
    .then(() => undefined)
    .catch((error: unknown) => {
      // Не валим процесс из-за режима журнала: без WAL приложение работает.
      console.error("Не удалось включить WAL для SQLite importer:", error);
    });
}
