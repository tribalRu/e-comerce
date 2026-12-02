// Каталог публичных файлов сайта (фото товаров, баннеры).
//
// По умолчанию — public/ рядом с приложением (dev, next start). В standalone-
// проде задаётся PUBLIC_DIR: файлы, загруженные в CMS и импортированные
// importer'ом, должны лежать в постоянном каталоге, а не внутри сборки
// (иначе они теряются при каждой пересборке).

import path from "node:path";

/** Корневой каталог публичных файлов. */
export function publicDir(): string {
  return process.env.PUBLIC_DIR?.trim() || path.join(process.cwd(), "public");
}
