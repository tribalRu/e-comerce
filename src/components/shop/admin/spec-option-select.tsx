"use client";

// Выпадающий список значений характеристики с общим справочником.
//
// В меню сверху — «Добавить» (над разделителем), затем сами значения, снизу —
// «Редактировать список». И «Добавить», и «Редактировать» открывают одну
// модалку справочника: в ней можно добавить, переименовать или удалить
// значение. Для зависимых полей (тип волос → длина волос) показываются только
// варианты выбранного родителя.

import { useMemo, useState } from "react";
import {
  Check,
  ChevronsUpDown,
  Pencil,
  Plus,
  Settings2,
  Trash2,
  X,
} from "lucide-react";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { SPEC_OPTION_FIELDS, type SpecOptionField, type SpecOptionItem } from "@/lib/spec-options";
import { useSpecOptions } from "./spec-options-context";

const NO_PARENT = "__none__";

interface SpecOptionSelectProps {
  id: string;
  field: SpecOptionField;
  /** Выбранные значения; для одиночного поля — 0 или 1 элемент */
  values: string[];
  onChange: (values: string[]) => void;
  /** Значение родительского поля для зависимого списка */
  parentValue?: string;
  placeholder?: string;
}

export function SpecOptionSelect({
  id,
  field,
  values,
  onChange,
  parentValue,
  placeholder,
}: SpecOptionSelectProps) {
  const meta = SPEC_OPTION_FIELDS[field];
  const { loading, options, optionsFor, addOption, updateOption, deleteOption } =
    useSpecOptions();
  const { toast } = useToast();

  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [managerOpen, setManagerOpen] = useState(false);
  const [managerMode, setManagerMode] = useState<"add" | "manage">("manage");
  const [addValue, setAddValue] = useState("");
  const [addParent, setAddParent] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editValue, setEditValue] = useState("");
  const [editParent, setEditParent] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<SpecOptionItem | null>(null);

  const parentField = meta.parentField;
  const parentItems = parentField ? options[parentField] ?? [] : [];
  const available = useMemo(
    () => optionsFor(field, parentField ? parentValue : undefined),
    [optionsFor, field, parentField, parentValue]
  );

  const chosen = new Set(values);
  const display = values.join(", ");

  const choose = (value: string) => {
    if (meta.multi) {
      if (chosen.has(value)) {
        onChange(values.filter((item) => item !== value));
        return;
      }
      if (meta.maxItems && values.length >= meta.maxItems) {
        toast({
          title: `Можно выбрать не больше ${meta.maxItems}`,
          variant: "destructive",
        });
        return;
      }
      onChange([...values, value]);
      return;
    }
    onChange([value]);
    setOpen(false);
  };

  const clear = () => onChange([]);

  const openManager = (mode: "add" | "manage") => {
    setManagerMode(mode);
    setAddValue(mode === "add" ? search.trim() : "");
    setAddParent(parentField ? parentValue ?? "" : "");
    setEditingId(null);
    setManagerOpen(true);
    setSearch("");
    setOpen(false);
  };

  const handleAdd = async () => {
    const value = addValue.trim();
    if (!value) {
      toast({
        title: "Введите значение",
        description: "Пустое значение добавить нельзя",
        variant: "destructive",
      });
      return;
    }
    const ok = await addOption(field, value, parentField ? addParent : undefined);
    if (ok) {
      setAddValue("");
      if (meta.multi) {
        // Новое значение сразу выбираем, если ещё есть место
        if (!chosen.has(value) && (!meta.maxItems || values.length < meta.maxItems)) {
          onChange([...values, value]);
        }
      } else {
        // Новое значение сразу подставляем в поле — так быстрее
        onChange([value]);
      }
    }
  };

  const startEdit = (item: SpecOptionItem) => {
    setEditingId(item.id);
    setEditValue(item.value);
    setEditParent(item.parentValue);
  };

  const saveEdit = async () => {
    if (editingId === null) return;
    const ok = await updateOption(
      editingId,
      editValue,
      parentField ? editParent : undefined
    );
    if (ok) setEditingId(null);
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    const ok = await deleteOption(target.id);
    setDeleteTarget(null);
    if (ok) {
      toast({
        title: "Значение удалено",
        description: `«${target.value}» убрано из справочника`,
      });
      // Удалённое значение больше не должно оставаться в форме
      if (chosen.has(target.value)) {
        onChange(values.filter((value) => value !== target.value));
      }
    }
  };

  const rows = options[field] ?? [];
  const groupedRows = useMemo(() => {
    if (!parentField) return [{ parent: "", items: rows }];
    const groups = new Map<string, SpecOptionItem[]>();
    for (const item of rows) {
      const key = item.parentValue;
      const list = groups.get(key) ?? [];
      list.push(item);
      groups.set(key, list);
    }
    return [...groups.entries()].map(([parent, items]) => ({ parent, items }));
  }, [rows, parentField]);

  const parentLabel = parentField ? SPEC_OPTION_FIELDS[parentField].label : "";

  return (
    <>
      <div className="relative mt-1.5">
        <Popover
          open={open}
          onOpenChange={(value) => {
            setOpen(value);
            // Сброс поиска при закрытии меню
            if (!value) setSearch("");
          }}
        >
          <PopoverTrigger asChild>
            <button
              id={id}
              type="button"
              role="combobox"
              aria-expanded={open}
              aria-controls={`${id}-list`}
              className={cn(
                "border-input dark:bg-input/30 flex h-9 w-full min-w-0 items-center gap-2 rounded-md border bg-transparent px-3 py-1 text-left text-base shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] md:text-sm",
                values.length ? "" : "text-muted-foreground",
                values.length ? "pr-14" : "pr-8"
              )}
            >
              <span className="truncate">{display || placeholder || "Не указано"}</span>
              <ChevronsUpDown className="ml-auto size-4 shrink-0 opacity-50" />
            </button>
          </PopoverTrigger>
          <PopoverContent
            className="w-(--radix-popover-trigger-width) min-w-56 p-0"
            align="start"
          >
            <Command>
              <CommandInput
                placeholder={meta.multi ? `Поиск: ${meta.label}` : `Поиск: ${meta.label}`}
                value={search}
                onValueChange={setSearch}
              />
              <CommandList id={`${id}-list`}>
                <CommandItem
                  value={`add ${search}`}
                  onSelect={() => openManager("add")}
                  className="font-semibold"
                >
                  <Plus className="size-4" aria-hidden="true" />
                  Добавить{search.trim() ? ` «${search.trim()}»` : ""}
                </CommandItem>
                <CommandSeparator />
                <CommandEmpty>
                  {loading ? "Загрузка…" : "Нет подходящих значений"}
                </CommandEmpty>
                {available.map((item) => {
                  const selected = chosen.has(item.value);
                  return (
                    <CommandItem
                      key={item.id}
                      value={item.value}
                      onSelect={() => choose(item.value)}
                    >
                      <Check
                        className={cn("size-4", selected ? "opacity-100" : "opacity-0")}
                        aria-hidden="true"
                      />
                      <span className="truncate">{item.value}</span>
                      {parentField && item.parentValue ? (
                        <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                          {item.parentValue}
                        </span>
                      ) : null}
                    </CommandItem>
                  );
                })}
                <CommandSeparator />
                <CommandItem
                  value="edit spec options"
                  forceMount
                  onSelect={() => openManager("manage")}
                >
                  <Settings2 className="size-4" aria-hidden="true" />
                  Редактировать список
                </CommandItem>
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
        {values.length > 0 ? (
          <button
            type="button"
            onClick={clear}
            aria-label={`Очистить: ${meta.label}`}
            className="text-muted-foreground hover:text-foreground absolute top-1/2 right-8 -translate-y-1/2 rounded-sm p-0.5"
          >
            <X className="size-3.5" />
          </button>
        ) : null}
      </div>

      <Dialog open={managerOpen} onOpenChange={setManagerOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Справочник: {meta.label}</DialogTitle>
            <DialogDescription>
              {parentField
                ? `Значения типа зависят от поля «${parentLabel}». Добавляйте, переименовывайте и удаляйте варианты здесь — меню характеристик обновится сразу.`
                : "Добавляйте, переименовывайте и удаляйте варианты — меню характеристик обновится сразу."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
              <div className={parentField ? "grid gap-2 sm:grid-cols-2" : ""}>
                <div>
                  <Label htmlFor={`${id}-add-value`}>Новое значение</Label>
                  <Input
                    id={`${id}-add-value`}
                    value={addValue}
                    onChange={(event) => setAddValue(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        void handleAdd();
                      }
                    }}
                    placeholder={`Например: ${available[0]?.value ?? "значение"}`}
                    className="mt-1.5"
                    maxLength={meta.maxLength}
                    autoFocus={managerMode === "add"}
                  />
                </div>
                {parentField ? (
                  <div>
                    <Label htmlFor={`${id}-add-parent`}>{parentLabel}</Label>
                    <Select
                      value={addParent || NO_PARENT}
                      onValueChange={(value) =>
                        setAddParent(value === NO_PARENT ? "" : value)
                      }
                    >
                      <SelectTrigger id={`${id}-add-parent`} className="mt-1.5 w-full">
                        <SelectValue placeholder="Без привязки" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NO_PARENT}>Без привязки</SelectItem>
                        {parentItems.map((item) => (
                          <SelectItem key={item.id} value={item.value}>
                            {item.value}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}
              </div>
              <Button
                type="button"
                onClick={() => void handleAdd()}
                className="self-end rounded-full"
              >
                <Plus className="size-4" aria-hidden="true" />
                Добавить
              </Button>
            </div>

            <div className="thin-scrollbar max-h-72 space-y-3 overflow-y-auto pr-1">
              {rows.length === 0 ? (
                <p className="text-sm text-muted-foreground">Список пока пуст.</p>
              ) : null}
              {groupedRows.map((group) => (
                <div key={group.parent || "none"} className="space-y-1.5">
                  {parentField ? (
                    <p className="text-xs font-bold uppercase tracking-wide text-gray-400">
                      {group.parent || "Без привязки"}
                    </p>
                  ) : null}
                  {group.items.map((item) =>
                    editingId === item.id ? (
                      <div
                        key={item.id}
                        className="grid gap-2 rounded-md border border-gray-200 p-2 sm:grid-cols-[1fr_auto]"
                      >
                        <div className={parentField ? "grid gap-2 sm:grid-cols-2" : ""}>
                          <Input
                            value={editValue}
                            onChange={(event) => setEditValue(event.target.value)}
                            maxLength={meta.maxLength}
                            aria-label={`Значение: ${item.value}`}
                          />
                          {parentField ? (
                            <Select
                              value={editParent || NO_PARENT}
                              onValueChange={(value) =>
                                setEditParent(value === NO_PARENT ? "" : value)
                              }
                            >
                              <SelectTrigger className="w-full">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value={NO_PARENT}>Без привязки</SelectItem>
                                {parentItems.map((parent) => (
                                  <SelectItem key={parent.id} value={parent.value}>
                                    {parent.value}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          ) : null}
                        </div>
                        <div className="flex gap-1">
                          <Button
                            type="button"
                            size="icon"
                            variant="outline"
                            aria-label="Сохранить значение"
                            onClick={() => void saveEdit()}
                          >
                            <Check className="size-4" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            aria-label="Отменить правку"
                            onClick={() => setEditingId(null)}
                          >
                            <X className="size-4" />
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div
                        key={item.id}
                        className="flex items-center gap-2 rounded-md px-3 py-2.5 hover:bg-gray-50 dark:hover:bg-gray-100/10"
                      >
                        <span className="min-w-0 flex-1 truncate text-base">{item.value}</span>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Изменить «${item.value}»`}
                          onClick={() => startEdit(item)}
                        >
                          <Pencil className="size-5" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Удалить «${item.value}»`}
                          onClick={() => setDeleteTarget(item)}
                        >
                          <Trash2 className="size-5" />
                        </Button>
                      </div>
                    )
                  )}
                </div>
              ))}
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setManagerOpen(false)}>
              Готово
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(value) => {
          if (!value) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить значение?</AlertDialogTitle>
            <AlertDialogDescription>
              «{deleteTarget?.value}» исчезнет из справочника «{meta.label}».
              {parentField
                ? " Связанные варианты зависимого списка тоже будут удалены."
                : " У уже сохранённых товаров текст характеристики не изменится."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction onClick={() => void confirmDelete()}>
              Удалить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
