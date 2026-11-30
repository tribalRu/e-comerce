"use client";

// Вкладка «Словарь» админ-панели: ручные EN→RU алиасы характеристик.
// Список алиасов — через прокси сайта /api/importer/spec-aliases (браузер не
// ходит в importer напрямую), значения характеристик — из справочника сайта
// /api/spec-options. Поля и их подписи берём из SPEC_OPTION_FIELDS: мультиполя
// исключены — алиасы только для скалярных характеристик.

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Pencil, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import {
  SPEC_OPTION_FIELDS,
  groupSpecOptions,
  type SpecOptionField,
  type SpecOptionItem,
} from "@/lib/spec-options";

interface SpecAlias {
  id: number;
  field: string;
  enValue: string;
  ruValue: string;
  createdAt: string;
  updatedAt: string;
}

/** Скалярные поля характеристик (мультиполя для алиасов не подходят). */
const SCALAR_FIELDS = Object.entries(SPEC_OPTION_FIELDS)
  .filter(([, meta]) => !meta.multi)
  .map(([field, meta]) => ({ field: field as SpecOptionField, label: meta.label }));

/** Русская подпись поля характеристики. */
function fieldLabel(aliasField: string): string {
  return SCALAR_FIELDS.find((item) => item.field === aliasField)?.label ?? aliasField;
}

/** Сообщение об ошибке из ответа прокси ({ error: { code, message } }). */
async function readError(response: Response, fallback: string): Promise<string> {
  const data = (await response.json().catch(() => null)) as {
    error?: { message?: string } | string;
  } | null;
  const error = data?.error;
  if (typeof error === "string" && error) return error;
  if (error && typeof error === "object" && error.message) return error.message;
  return fallback;
}

export function SpecAliasesTab() {
  const { toast } = useToast();
  const [aliases, setAliases] = useState<SpecAlias[] | null>(null);
  const [optionsByField, setOptionsByField] = useState<Record<string, SpecOptionItem[]>>({});

  // Форма добавления
  const [field, setField] = useState("");
  const [ruValue, setRuValue] = useState("");
  const [enValue, setEnValue] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Правка строки
  const [editing, setEditing] = useState<SpecAlias | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const loadAliases = useCallback(async () => {
    try {
      const response = await fetch("/api/importer/spec-aliases", { cache: "no-store" });
      if (!response.ok) {
        throw new Error(await readError(response, "Не удалось загрузить словарь"));
      }
      const data = (await response.json()) as { items?: SpecAlias[] };
      setAliases(Array.isArray(data.items) ? data.items : []);
    } catch (error) {
      // Список не очищаем: неудачная перезагрузка не должна выглядеть как
      // «алиасов нет» — админ решит, что их удалили, и создаст заново.
      toast({
        title: "Словарь не загрузился",
        description: error instanceof Error ? error.message : undefined,
        variant: "destructive",
      });
    }
  }, [toast]);

  const loadOptions = useCallback(async () => {
    try {
      const response = await fetch("/api/spec-options", { cache: "no-store" });
      if (!response.ok) {
        throw new Error(await readError(response, "Не удалось загрузить справочники"));
      }
      const data = (await response.json()) as { items?: SpecOptionItem[] };
      setOptionsByField(groupSpecOptions(data.items ?? []));
    } catch (error) {
      toast({
        title: "Справочники не загрузились",
        description: error instanceof Error ? error.message : undefined,
        variant: "destructive",
      });
    }
  }, [toast]);

  useEffect(() => {
    void loadAliases();
    void loadOptions();
  }, [loadAliases, loadOptions]);

  /** Значения выбранного поля без дублей (у зависимых полей значения повторяются). */
  const fieldValues = useMemo(() => {
    const values: string[] = [];
    const seen = new Set<string>();
    for (const item of optionsByField[field] ?? []) {
      if (seen.has(item.value)) continue;
      seen.add(item.value);
      values.push(item.value);
    }
    return values;
  }, [field, optionsByField]);

  /** Значения поля алиаса для правки + текущее значение (если его убрали из справочника). */
  const editValues = useMemo(() => {
    if (!editing) return [];
    const values: string[] = [];
    const seen = new Set<string>();
    for (const item of optionsByField[editing.field] ?? []) {
      if (seen.has(item.value)) continue;
      seen.add(item.value);
      values.push(item.value);
    }
    if (!seen.has(editing.ruValue)) values.unshift(editing.ruValue);
    return values;
  }, [editing, optionsByField]);

  const handleAdd = async () => {
    const en = enValue.trim();
    if (!field || !ruValue || !en) {
      toast({
        title: "Заполните все поля",
        description: "Выберите поле и RU-значение, укажите EN-значение",
        variant: "destructive",
      });
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/importer/spec-aliases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ field, enValue: en, ruValue }),
      });
      if (!response.ok) {
        throw new Error(await readError(response, "Не удалось добавить алиас"));
      }
      toast({ title: "Алиас добавлен", description: `${en} → ${ruValue}` });
      setEnValue("");
      await loadAliases();
    } catch (error) {
      toast({
        title: "Не удалось добавить алиас",
        description: error instanceof Error ? error.message : "Попробуйте ещё раз",
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const startEdit = (alias: SpecAlias) => {
    setEditing(alias);
  };

  const saveEdit = async () => {
    if (!editing) return;
    const en = editing.enValue.trim();
    if (!en || !editing.ruValue) {
      toast({
        title: "Заполните все поля",
        description: "EN- и RU-значения не могут быть пустыми",
        variant: "destructive",
      });
      return;
    }

    setSavingEdit(true);
    try {
      const response = await fetch(`/api/importer/spec-aliases/${editing.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enValue: en, ruValue: editing.ruValue }),
      });
      if (!response.ok) {
        throw new Error(await readError(response, "Не удалось сохранить алиас"));
      }
      toast({ title: "Алиас сохранён", description: `${en} → ${editing.ruValue}` });
      setEditing(null);
      await loadAliases();
    } catch (error) {
      toast({
        title: "Не удалось сохранить алиас",
        description: error instanceof Error ? error.message : "Попробуйте ещё раз",
        variant: "destructive",
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (alias: SpecAlias) => {
    try {
      const response = await fetch(`/api/importer/spec-aliases/${alias.id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        throw new Error(await readError(response, "Не удалось удалить алиас"));
      }
      toast({ title: "Алиас удалён", description: `${alias.enValue} → ${alias.ruValue}` });
      if (editing?.id === alias.id) setEditing(null);
      await loadAliases();
    } catch (error) {
      toast({
        title: "Не удалось удалить алиас",
        description: error instanceof Error ? error.message : "Попробуйте ещё раз",
        variant: "destructive",
      });
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-gray-200 bg-white p-4 sm:p-5">
        <h2 className="text-base font-bold text-gray-900">Словарь EN→RU</h2>
        <p className="mt-1 text-xs leading-snug text-gray-500">
          Ручные алиасы для характеристик: при импорте значение из источника
          подставляется в перевод. Поле фиксируется при создании — правьте
          EN- и RU-значения. Свои значения (имена, названия серий) добавляются
          во вкладке «Справочник» — здесь они появляются в списке RU-значений.
        </p>

        <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
          <div>
            <Label htmlFor="alias-field">Поле</Label>
            <Select
              value={field}
              onValueChange={(value) => {
                setField(value);
                setRuValue("");
              }}
            >
              <SelectTrigger id="alias-field" className="mt-1.5 w-full">
                <SelectValue placeholder="Выберите поле" />
              </SelectTrigger>
              <SelectContent>
                {SCALAR_FIELDS.map((item) => (
                  <SelectItem key={item.field} value={item.field}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <Label htmlFor="alias-ru">RU-значение</Label>
            <Select value={ruValue} onValueChange={setRuValue} disabled={!field}>
              <SelectTrigger id="alias-ru" className="mt-1.5 w-full">
                <SelectValue placeholder="Выберите значение" />
              </SelectTrigger>
              <SelectContent>
                {fieldValues.map((value) => (
                  <SelectItem key={value} value={value}>
                    {value}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <Label htmlFor="alias-en">EN-значение</Label>
            <Input
              id="alias-en"
              value={enValue}
              onChange={(event) => setEnValue(event.target.value)}
              placeholder="Например: Fashion Doll"
              className="mt-1.5"
              maxLength={80}
            />
          </div>

          <Button
            type="button"
            onClick={() => void handleAdd()}
            disabled={submitting}
            className="rounded-full bg-[#CC0000] text-white hover:bg-[#A80000]"
          >
            {submitting ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Plus className="size-4" aria-hidden="true" />
            )}
            Добавить
          </Button>
        </div>
      </div>

      <div className="rounded-xl border border-gray-200 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-gray-900">Алиасы</h2>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadAliases()}
            className="rounded-full"
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Обновить список
          </Button>
        </div>

        {aliases === null ? (
          <p className="mt-4 text-sm text-gray-500">Загружаем словарь…</p>
        ) : aliases.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-gray-300 py-10 text-center">
            <p className="text-sm font-bold text-gray-900">Алиасов пока нет</p>
            <p className="mt-1 text-xs text-gray-500">
              Добавьте первый алиас формой выше — он сохранится в базе importer'а.
            </p>
          </div>
        ) : (
          <div className="mt-4 overflow-hidden rounded-lg border border-gray-200">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Поле</TableHead>
                  <TableHead>EN</TableHead>
                  <TableHead>RU</TableHead>
                  <TableHead className="w-[104px] text-right">Действия</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {aliases.map((alias) =>
                  editing?.id === alias.id ? (
                    <TableRow key={alias.id}>
                      <TableCell className="text-sm text-gray-600">
                        {fieldLabel(alias.field)}
                      </TableCell>
                      <TableCell>
                        <Input
                          value={editing.enValue}
                          onChange={(event) =>
                            setEditing({ ...editing, enValue: event.target.value })
                          }
                          aria-label="EN-значение"
                          maxLength={80}
                          className="h-9"
                        />
                      </TableCell>
                      <TableCell>
                        <Select
                          value={editing.ruValue}
                          onValueChange={(value) =>
                            setEditing({ ...editing, ruValue: value })
                          }
                        >
                          <SelectTrigger aria-label="RU-значение" className="w-full">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {editValues.map((value) => (
                              <SelectItem key={value} value={value}>
                                {value}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            disabled={savingEdit}
                            onClick={() => void saveEdit()}
                            aria-label="Сохранить алиас"
                            className="size-9 rounded-full text-gray-600 hover:bg-gray-100 hover:text-gray-900"
                          >
                            {savingEdit ? (
                              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                            ) : (
                              <Pencil className="size-4" aria-hidden="true" />
                            )}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => setEditing(null)}
                            aria-label="Отменить правку"
                            className="size-9 rounded-full text-gray-600 hover:bg-gray-100 hover:text-gray-900"
                          >
                            <X className="size-4" aria-hidden="true" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : (
                    <TableRow key={alias.id}>
                      <TableCell className="text-sm text-gray-600">
                        {fieldLabel(alias.field)}
                      </TableCell>
                      <TableCell className="text-sm font-semibold text-gray-900">
                        {alias.enValue}
                      </TableCell>
                      <TableCell className="text-sm text-gray-600">{alias.ruValue}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => startEdit(alias)}
                            aria-label={`Редактировать: ${alias.enValue}`}
                            className="size-9 rounded-full text-gray-600 hover:bg-gray-100 hover:text-gray-900"
                          >
                            <Pencil className="size-4" aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => void handleDelete(alias)}
                            aria-label={`Удалить: ${alias.enValue}`}
                            className="size-9 rounded-full text-[#CC0000] hover:bg-[#FCE8E8] hover:text-[#A80000]"
                          >
                            <Trash2 className="size-4" aria-hidden="true" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ),
                )}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </div>
  );
}
