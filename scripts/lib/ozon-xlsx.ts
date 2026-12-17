// Чтение XLSX-выгрузки Ozon: строки ПВЗ с первого листа.
// Общее для импорта (import-ozon-points.ts) и статуса (ozon-points-status.ts).

import * as XLSX from "xlsx";

export interface OzonSheetRow {
  type: string;
  region: string;
  city: string;
  address: string;
  technicalName: string;
  hours: string;
}

/** Строки ПВЗ: заголовок ищется по «Адрес пункта» (он не на первой строке). */
export function readOzonRows(path: string): OzonSheetRow[] {
  const workbook = XLSX.readFile(path);
  const sheet = workbook.Sheets[workbook.SheetNames[0] ?? ""];
  if (!sheet) throw new Error("В файле нет листов");
  const table = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "" });
  const headerIndex = table.findIndex((row) => row.includes("Адрес пункта"));
  if (headerIndex < 0) throw new Error("Не найдена строка заголовков «Адрес пункта»");
  const header = table[headerIndex].map((cell) => String(cell));
  const value = (row: unknown[], name: string): string => {
    const index = header.indexOf(name);
    return index >= 0 ? String(row[index] ?? "").trim() : "";
  };
  return table.slice(headerIndex + 1).flatMap((row) => {
    const address = value(row, "Адрес пункта");
    const technicalName = value(row, "Техническое название");
    if (!address || !technicalName) return [];
    return [
      {
        type: value(row, "Тип точки"),
        region: value(row, "Регион"),
        city: value(row, "Город"),
        address,
        technicalName,
        hours: value(row, "Время приёмки"),
      },
    ];
  });
}
