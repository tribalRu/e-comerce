"use client";

// Загрузка и изменение справочников характеристик (GET/POST/PUT/DELETE
// /api/spec-options). Один провайдер на страницу редактирования товара:
// все выпадающие списки видят общий набор значений и сразу обновляются после
// добавления, правки или удаления.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { groupSpecOptions, type SpecOptionField, type SpecOptionItem } from "@/lib/spec-options";
import { useToast } from "@/hooks/use-toast";

type OptionsByField = Record<string, SpecOptionItem[]>;

interface SpecOptionsContextValue {
  loading: boolean;
  /** Все значения по ключам характеристик */
  options: OptionsByField;
  /** Значения поля (для зависимого — подходящие под parentValue и общие) */
  optionsFor: (field: SpecOptionField, parentValue?: string) => SpecOptionItem[];
  addOption: (
    field: SpecOptionField,
    value: string,
    parentValue?: string
  ) => Promise<boolean>;
  updateOption: (id: number, value: string, parentValue?: string) => Promise<boolean>;
  deleteOption: (id: number) => Promise<boolean>;
  reload: () => Promise<void>;
}

const SpecOptionsContext = createContext<SpecOptionsContextValue | null>(null);

async function readError(response: Response): Promise<string> {
  const data = (await response.json().catch(() => null)) as { error?: unknown } | null;
  return typeof data?.error === "string" ? data.error : "Не удалось сохранить справочник";
}

export function SpecOptionsProvider({ children }: { children: ReactNode }) {
  const { toast } = useToast();
  const [options, setOptions] = useState<OptionsByField>({});
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/spec-options", { cache: "no-store" });
      if (!response.ok) {
        throw new Error(await readError(response));
      }
      const data = (await response.json()) as { items: SpecOptionItem[] };
      setOptions(groupSpecOptions(data.items ?? []));
    } catch (error) {
      toast({
        title: "Справочники не загрузились",
        description: error instanceof Error ? error.message : undefined,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    // Загрузка асинхронная: setState происходит после await, а не в теле эффекта
    void (async () => {
      await load();
    })();
  }, [load]);

  const optionsFor = useCallback(
    (field: SpecOptionField, parentValue?: string) => {
      // Списки в форме - по алфавиту (не по времени добавления).
      const items = [...(options[field] ?? [])].sort((left, right) =>
        left.value.localeCompare(right.value, "ru"),
      );
      // Для зависимого поля показываем варианты выбранного родителя и общие
      if (!parentValue) return items;
      return items.filter(
        (item) => item.parentValue === "" || item.parentValue === parentValue
      );
    },
    [options]
  );

  const addOption = useCallback(
    async (field: SpecOptionField, value: string, parentValue?: string) => {
      try {
        const response = await fetch("/api/spec-options", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ field, value, parentValue }),
        });
        if (!response.ok) {
          throw new Error(await readError(response));
        }
        await load();
        return true;
      } catch (error) {
        toast({
          title: "Не удалось добавить значение",
          description: error instanceof Error ? error.message : undefined,
          variant: "destructive",
        });
        return false;
      }
    },
    [load, toast]
  );

  const updateOption = useCallback(
    async (id: number, value: string, parentValue?: string) => {
      try {
        const response = await fetch(`/api/spec-options/${id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ value, parentValue }),
        });
        if (!response.ok) {
          throw new Error(await readError(response));
        }
        await load();
        return true;
      } catch (error) {
        toast({
          title: "Не удалось изменить значение",
          description: error instanceof Error ? error.message : undefined,
          variant: "destructive",
        });
        return false;
      }
    },
    [load, toast]
  );

  const deleteOption = useCallback(
    async (id: number) => {
      try {
        const response = await fetch(`/api/spec-options/${id}`, { method: "DELETE" });
        if (!response.ok) {
          throw new Error(await readError(response));
        }
        await load();
        return true;
      } catch (error) {
        toast({
          title: "Не удалось удалить значение",
          description: error instanceof Error ? error.message : undefined,
          variant: "destructive",
        });
        return false;
      }
    },
    [load, toast]
  );

  const value = useMemo<SpecOptionsContextValue>(
    () => ({
      loading,
      options,
      optionsFor,
      addOption,
      updateOption,
      deleteOption,
      reload: load,
    }),
    [loading, options, optionsFor, addOption, updateOption, deleteOption, load]
  );

  return <SpecOptionsContext.Provider value={value}>{children}</SpecOptionsContext.Provider>;
}

export function useSpecOptions(): SpecOptionsContextValue {
  const context = useContext(SpecOptionsContext);
  if (!context) {
    throw new Error("useSpecOptions должен вызываться внутри SpecOptionsProvider");
  }
  return context;
}
