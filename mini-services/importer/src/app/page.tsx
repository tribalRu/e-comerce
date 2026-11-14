/**
 * Заглушка админки импорта (этап 1 — только инфраструктура).
 * Интерфейс импорта появится на этапе 7, API импорта — на этапе 3.
 */
export default function ImporterHomePage() {
  return (
    <main style={{ maxWidth: 640, margin: "0 auto", padding: "48px 24px" }}>
      <h1 style={{ fontSize: 28, marginBottom: 8 }}>Модуль импорта</h1>
      <p style={{ color: "#555", marginTop: 0 }}>
        Этап 1 — инфраструктура. Сервис работает на порту 3001 отдельно от сайта.
      </p>

      <ul style={{ lineHeight: 1.8, paddingLeft: 20 }}>
        <li>Общая SQLite-база и Prisma-схема сайта</li>
        <li>Очередь BullMQ в Redis и отдельный воркер</li>
        <li>Хранилище изображений: LocalDiskStorage (dev) / S3Storage (prod)</li>
      </ul>

      <p>
        <a href="/api/health" style={{ color: "#c00" }}>
          GET /api/health
        </a>{" "}
        — состояние SQLite, Redis и хранилища.
      </p>
    </main>
  );
}
