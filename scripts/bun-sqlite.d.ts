// Минимальные типы bun:sqlite для наших скриптов.
// Глобальный bun-types не подключаем: он переопределяет fetch и ломает
// типы в tests/setup.ts сайта.
declare module "bun:sqlite" {
  export interface Statement {
    run(params?: Record<string, unknown>): unknown;
    get(): unknown;
    all(): unknown[];
  }

  export class Database {
    constructor(filename: string, options?: { readonly?: boolean });
    query(sql: string): Statement;
    prepare(sql: string): Statement;
    exec(sql: string): void;
    close(): void;
  }
}
