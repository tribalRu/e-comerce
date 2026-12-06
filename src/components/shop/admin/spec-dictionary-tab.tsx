"use client";

// Вкладка «Справочник» админ-панели: значения характеристик товара.
// Справочник — источник правды для выпадающих списков формы товара, для
// ручного словаря EN→RU (алиасы ссылаются на значения справочника) и для
// проверки перевода при импорте. Свои имена и названия серий добавляются
// здесь: «Barbie Dreamtop» в поле «Персонаж», «Dream Ella» в «Линейку».

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Pencil, Plus, RefreshCw, Trash2, X } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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
  SPEC_OPTION_FIELD_KEYS,
  SPEC_OPTION_FIELDS,
  groupSpecOptions,
  type SpecOptionField,
  type SpecOptionItem,
} from "@/lib/spec-options";
import { cn } from "@/lib/utils";

interface SpecAlias {
  id: number;
  field: string;
  ruValue: string;
}

/** Текст ошибки из ответа API: { error: "…" } или { error: { message } }. */
async function readError(response: Response, fallback: string): Promise<string> {
  const data = (await response.json().catch(() => null)) as {
    error?: { message?: string } | string;
  } | null;
  const error = data?.error;
  if (typeof error === "string" && error) return error;
  if (error && typeof error === "object" && error.message) return error.message;
  return fallback;
}

export function SpecDictionaryTab() {
  const { toast } = useToast();
  const [options, setOptions] = useState<Record<string, SpecOptionItem[]>>({});
  const [field, setField] = useState<SpecOptionField>(SPEC_OPTION_FIELD_KEYS[0]);
  const [usage, setUsage] = useState<Record<string, number>>({});
  const [aliases, setAliases] = useState<SpecAlias[] | null>(null);

  const [newValue, setNewValue] = useState("");
  const [newParent, setNewParent] = useState("");
  const [editing, setEditing] = useState<{
    id: number;
    value: string;
    parentValue: string;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SpecOptionItem | null>(null);
  const [busy, setBusy] = useState(false);

  const meta = SPEC_OPTION_FIELDS[field];
  const parentField = meta.parentField;

  const loadOptions = useCallback(async () => {
    try {
      const response = await fetch("/api/spec-options", { cache: "no-store" });
      if (!response.ok) {
        throw new Error(await readError(response, "Не удалось загрузить справочник"));
      }
      const data = (await response.json()) as { items?: SpecOptionItem[] };
      setOptions(groupSpecOptions(data.items ?? []));
    } catch (error) {
      toast({
        title: "Справочник не загрузился",
        description: error instanceof Error ? error.message : undefined,
        variant: "destructive",
      });
    }
  }, [toast]);

  const loadAliases = useCallback(async () => {
    try {
      const response = await fetch("/api/importer/spec-aliases", { cache: "no-store" });
      if (!response.ok) {
        throw new Error(await readError(response, "Не удалось загрузить словарь"));
      }
      const data = (await response.json()) as { items?: SpecAlias[] };
      setAliases(Array.isArray(data.items) ? data.items : []);
    } catch (error) {
      // Счётчики алиасов показываем как «—», а не как 0: иначе админ решит,
      // что алиасов нет, и удалит значение, которое алиасом занято.
      setAliases(null);
      toast({
        title: "Словарь EN→RU не загрузился",
        description: error instanceof Error ? error.message : undefined,
        variant: "destructive",
      });
    }
  }, [toast]);

  const loadUsage = useCallback(
    async (target: SpecOptionField) => {
      try {
        const response = await fetch(
          `/api/spec-options/usage?field=${encodeURIComponent(target)}`,
          { cache: "no-store" },
        );
        if (!response.ok) {
          throw new Error(await readError(response, "Не удалось посчитать товары"));
        }
        const data = (await response.json()) as { counts?: Record<string, number> };
        setUsage(data.counts ?? {});
      } catch (error) {
        setUsage({});
        toast({
          title: "Счётчик товаров не загрузился",
          description: error instanceof Error ? error.message : undefined,
          variant: "destructive",
        });
      }
    },
    [toast],
  );

  useEffect(() => {
    void loadOptions();
    void loadAliases();
  }, [loadOptions, loadAliases]);

  useEffect(() => {
    void loadUsage(field);
  }, [field, loadUsage]);

  // Содержимое поля справочника — по алфавиту (русская сортировка), а не
  // по служебному порядку sort: так админ находит значение глазами.
  const items = useMemo(
    () => [...(options[field] ?? [])].sort((a, b) => a.value.localeCompare(b.value, "ru")),
    [options, field],
  );

  /** Значения поля-родителя (для зависимых полей) — без дублей. */
  const parentValues = useMemo(() => {
    if (!parentField) return [];
    const values: string[] = [];
    const seen = new Set<string>();
    for (const item of options[parentField] ?? []) {
      if (seen.has(item.value)) continue;
      seen.add(item.value);
      values.push(item.value);
    }
    return values.sort((a, b) => a.localeCompare(b, "ru"));
  }, [options, parentField]);

  /** Сколько алиасов ссылается на значение (null — словарь не загрузился). */
  const aliasCount = (value: string): number | null => {
    if (!aliases) return null;
    return aliases.filter((alias) => alias.field === field && alias.ruValue === value).length;
  };

  const handleAdd = async () => {
    const value = newValue.trim();
    if (!value) {
      toast({ title: "Введите значение", variant: "destructive" });
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/spec-options", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          field,
          value,
          parentValue: parentField ? newParent : "",
        }),
      });
      if (!response.ok) {
        throw new Error(await readError(response, "Не удалось добавить значение"));
      }
      toast({ title: "Значение добавлено", description: value });
      setNewValue("");
      setNewParent("");
      await loadOptions();
      await loadUsage(field);
    } catch (error) {
      toast({
        title: "Не удалось добавить значение",
        description: error instanceof Error ? error.message : undefined,
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editing) return;
    const value = editing.value.trim();
    if (!value) {
      toast({ title: "Значение не может быть пустым", variant: "destructive" });
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(`/api/spec-options/${editing.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          value,
          parentValue: parentField ? editing.parentValue : "",
        }),
      });
      if (!response.ok) {
        throw new Error(await readError(response, "Не удалось сохранить значение"));
      }
      toast({ title: "Значение сохранено", description: value });
      setEditing(null);
      await loadOptions();
      await loadUsage(field);
    } catch (error) {
      toast({
        title: "Не удалось сохранить значение",
        description: error instanceof Error ? error.message : undefined,
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/spec-options/${deleteTarget.id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        throw new Error(await readError(response, "Не удалось удалить значение"));
      }
      toast({ title: "Значение удалено", description: deleteTarget.value });
      setDeleteTarget(null);
      await loadOptions();
      await loadUsage(field);
    } catch (error) {
      // Диалог закрываем, иначе тост об ошибке остаётся под оверлеем.
      setDeleteTarget(null);
      toast({
        title: "Не удалось удалить значение",
        description: error instanceof Error ? error.message : undefined,
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const usageCount = (value: string): number => usage[value] ?? 0;

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-gray-200 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-gray-900">Справочник характеристик</h2>
            <p className="mt-1 max-w-2xl text-xs leading-snug text-gray-500">
              Значения из этого списка подставляются в характеристики товара и в
              ручной словарь EN→RU. Свои имена и названия серий добавляйте здесь:
              например «Barbie Dreamtop» в поле «Персонаж», «Dream Ella» — в
              «Линейку».
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              void loadOptions();
              void loadAliases();
              void loadUsage(field);
            }}
            className="rounded-full"
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Обновить
          </Button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
        <div className="rounded-xl border border-gray-200 bg-white p-4 sm:p-5">
          <h3 className="text-sm font-bold text-gray-900">Поля</h3>
          <div className="mt-3 flex flex-col gap-1">
            {SPEC_OPTION_FIELD_KEYS.map((key) => {
              const count = options[key]?.length ?? 0;
              const active = key === field;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setField(key);
                    setEditing(null);
                    setNewParent("");
                    // Счётчики предыдущего поля не относятся к новому.
                    setUsage({});
                  }}
                  aria-current={active}
                  className={cn(
                    "flex items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition-colors",
                    active
                      ? "bg-[#FCE8E8] font-semibold text-[#CC0000]"
                      : "text-gray-600 hover:bg-gray-50",
                  )}
                >
                  <span>{SPEC_OPTION_FIELDS[key].label}</span>
                  <span className="text-xs text-gray-400">{count}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="rounded-xl border border-gray-200 bg-white p-4 sm:p-5">
          <h3 className="text-sm font-bold text-gray-900">{meta.label}</h3>

          <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
            <div>
              <Label htmlFor="dict-value">Новое значение</Label>
              <Input
                id="dict-value"
                value={newValue}
                onChange={(event) => setNewValue(event.target.value)}
                placeholder="Например: Barbie Dreamtop"
                maxLength={meta.maxLength}
                className="mt-1.5"
              />
            </div>
            {parentField ? (
              <div>
                <Label htmlFor="dict-parent">
                  Родитель ({SPEC_OPTION_FIELDS[parentField].label})
                </Label>
                <Select value={newParent} onValueChange={setNewParent}>
                  <SelectTrigger id="dict-parent" className="mt-1.5 w-full sm:w-56">
                    <SelectValue placeholder="Выберите родителя" />
                  </SelectTrigger>
                  <SelectContent>
                    {parentValues.map((value) => (
                      <SelectItem key={value} value={value}>
                        {value}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
            <Button
              type="button"
              onClick={() => void handleAdd()}
              disabled={busy}
              className="rounded-full bg-[#CC0000] text-white hover:bg-[#A80000]"
            >
              {busy ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Plus className="size-4" aria-hidden="true" />
              )}
              Добавить
            </Button>
          </div>

          {items.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-gray-300 py-10 text-center">
              <p className="text-sm font-bold text-gray-900">В этом поле пока нет значений</p>
              <p className="mt-1 text-xs text-gray-500">
                Добавьте первое значение формой выше.
              </p>
            </div>
          ) : (
            <div className="mt-4 overflow-hidden rounded-lg border border-gray-200">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Значение</TableHead>
                    {parentField ? <TableHead>Родитель</TableHead> : null}
                    <TableHead className="w-[92px] text-right">Товаров</TableHead>
                    <TableHead className="w-[92px] text-right">Алиасов</TableHead>
                    <TableHead className="w-[104px] text-right">Действия</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((item) =>
                    editing?.id === item.id ? (
                      <TableRow key={item.id}>
                        <TableCell>
                          <Input
                            value={editing.value}
                            onChange={(event) =>
                              setEditing({ ...editing, value: event.target.value })
                            }
                            aria-label="Значение"
                            maxLength={meta.maxLength}
                            className="h-9"
                          />
                        </TableCell>
                        {parentField ? (
                          <TableCell>
                            <Select
                              value={editing.parentValue}
                              onValueChange={(value) =>
                                setEditing({ ...editing, parentValue: value })
                              }
                            >
                              <SelectTrigger aria-label="Родитель" className="w-full">
                                <SelectValue placeholder="Не выбран" />
                              </SelectTrigger>
                              <SelectContent>
                                {parentValues.map((value) => (
                                  <SelectItem key={value} value={value}>
                                    {value}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </TableCell>
                        ) : null}
                        <TableCell className="text-right text-sm text-gray-600">
                          {usageCount(item.value)}
                        </TableCell>
                        <TableCell className="text-right text-sm text-gray-600">
                          {aliasCount(item.value) ?? "—"}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              disabled={busy}
                              onClick={() => void handleSaveEdit()}
                              aria-label="Сохранить значение"
                              className="size-9 rounded-full text-gray-600 hover:bg-gray-100 hover:text-gray-900"
                            >
                              {busy ? (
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
                      <TableRow key={item.id}>
                        <TableCell className="text-sm font-semibold text-gray-900">
                          {item.value}
                        </TableCell>
                        {parentField ? (
                          <TableCell className="text-sm text-gray-600">
                            {item.parentValue || "—"}
                          </TableCell>
                        ) : null}
                        <TableCell className="text-right text-sm text-gray-600">
                          {usageCount(item.value)}
                        </TableCell>
                        <TableCell className="text-right text-sm text-gray-600">
                          {aliasCount(item.value) ?? "—"}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() =>
                                setEditing({
                                  id: item.id,
                                  value: item.value,
                                  parentValue: item.parentValue,
                                })
                              }
                              aria-label={`Редактировать: ${item.value}`}
                              className="size-9 rounded-full text-gray-600 hover:bg-gray-100 hover:text-gray-900"
                            >
                              <Pencil className="size-4" aria-hidden="true" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() => setDeleteTarget(item)}
                              aria-label={`Удалить: ${item.value}`}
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

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить значение?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget
                ? `Значение «${deleteTarget.value}» используется в ${usageCount(deleteTarget.value)} товарах и ${
                    aliasCount(deleteTarget.value) ?? "неизвестно"
                  } алиасах. Зависимые варианты удалятся вместе с ним.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                void handleDelete();
              }}
              disabled={busy}
              className="bg-[#CC0000] text-white hover:bg-[#A80000]"
            >
              Удалить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
