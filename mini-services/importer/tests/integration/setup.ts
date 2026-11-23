// Изоляция окружения для проекта integration:
// Redis-префикс catalog-test-<pid> (общий с unit, но коммитится отдельно как
// документация по изоляции; тестов пока нет).

process.env.REDIS_QUEUE_PREFIX ??= `catalog-test-${process.pid}`;
