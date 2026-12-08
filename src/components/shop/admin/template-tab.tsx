"use client";

// Вкладка «Шаблон»: порядок блоков на главной.
// Фиксированные блоки (Меню, Логотипы, Баннер) показаны сверху заблокированными:
// они живут в шапке и в самом верху главной и не переставляются. Настраиваемые
// блоки перетаскиваются, добавляются и удаляются; лента коллекции выбирает одну
// из лент «Коллекций» (там её имя и картинка). Сохранение - PUT /api/settings
// { homeTemplate: { items } }.

import { useEffect, useMemo, useState } from "react";
import { GripVertical, Layers, Loader2, Lock, Plus, Save, Trash2 } from "lucide-react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  HOME_BLOCK_TYPES,
  MAX_HOME_BLOCKS,
  normalizeCollectionRibbons,
  normalizeHomeTemplate,
  type HomeBlock,
  type HomeBlockType,
  type SiteSettings,
} from "../types";

const BLOCK_LABELS: Record<HomeBlockType, string> = {
  categories: "Категории",
  ribbon: "Лента коллекций",
  hits: "Хиты продаж",
  new: "Новинки",
  sale: "Распродажа",
  clearance: "Ликвидация",
};

/** Фиксированные элементы главной: показываются, но не переставляются. */
const FIXED_BLOCKS = ["Меню", "Логотипы", "Баннер"] as const;

export function TemplateTab({
  settings,
  onSaved,
}: {
  settings: SiteSettings | null;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const [blocks, setBlocks] = useState<HomeBlock[]>(() => normalizeHomeTemplate(settings));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [newType, setNewType] = useState<HomeBlockType>("categories");

  const ribbons = useMemo(() => normalizeCollectionRibbons(settings), [settings]);
  const ribbonSlugs = useMemo(() => new Set(ribbons.map((ribbon) => ribbon.collectionSlug)), [ribbons]);

  useEffect(() => {
    if (!dirty) setBlocks(normalizeHomeTemplate(settings));
  }, [settings, dirty]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const patch = (id: string, value: Partial<HomeBlock>) => {
    setBlocks((current) => current.map((block) => (block.id === id ? { ...block, ...value } : block)));
    setDirty(true);
  };

  const remove = (id: string) => {
    setBlocks((current) => current.filter((block) => block.id !== id));
    setDirty(true);
  };

  const add = () => {
    if (blocks.length >= MAX_HOME_BLOCKS) {
      toast({ title: "Больше нельзя", description: `Максимум ${MAX_HOME_BLOCKS} блоков` });
      return;
    }
    const block: HomeBlock = {
      id: `${newType}-${Date.now().toString(36)}`,
      type: newType,
      ...(newType === "ribbon" && ribbons[0] ? { collectionSlug: ribbons[0].collectionSlug } : {}),
    };
    setBlocks((current) => [...current, block]);
    setDirty(true);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setBlocks((current) => {
      const from = current.findIndex((block) => block.id === active.id);
      const to = current.findIndex((block) => block.id === over.id);
      return from === -1 || to === -1 ? current : arrayMove(current, from, to);
    });
    setDirty(true);
  };

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ homeTemplate: { items: blocks } }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) throw new Error(data?.error ?? "Не удалось сохранить");
      setDirty(false);
      toast({ title: "Шаблон сохранён", description: "Порядок блоков на главной обновлён" });
      onSaved();
    } catch (error) {
      toast({
        title: "Не удалось сохранить шаблон",
        description: error instanceof Error ? error.message : "Попробуйте ещё раз",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section aria-label="Шаблон главной" className="rounded-xl border border-gray-200 bg-white p-5">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-base font-bold text-gray-900">
            <Layers className="size-4 text-[#CC0000]" aria-hidden="true" />
            Шаблон главной
          </h2>
          <p className="mt-1 text-xs text-gray-500">
            Порядок блоков сверху вниз. Фиксированные элементы всегда на своих местах.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          onClick={() => void save()}
          disabled={saving || !dirty}
          className="ml-auto rounded-full bg-[#CC0000] text-white hover:bg-[#A80000]"
        >
          {saving ? (
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Save className="size-3.5" aria-hidden="true" />
          )}
          Сохранить шаблон
        </Button>
      </div>

      {/* Фиксированные элементы */}
      <ul className="mt-4 space-y-2">
        {FIXED_BLOCKS.map((label) => (
          <li
            key={label}
            className="flex items-center gap-2 rounded-lg border border-dashed border-gray-200 bg-[#FAFAFA] p-2 text-sm font-semibold text-gray-400"
          >
            <Lock className="size-4" aria-hidden="true" />
            {label}
            <span className="ml-auto text-[11px] font-normal">фиксировано</span>
          </li>
        ))}
      </ul>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Select value={newType} onValueChange={(value) => setNewType(value as HomeBlockType)}>
          <SelectTrigger className="h-8 w-48 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {HOME_BLOCK_TYPES.map((type) => (
              <SelectItem key={type} value={type}>
                {BLOCK_LABELS[type]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={add}
          disabled={blocks.length >= MAX_HOME_BLOCKS || (newType === "ribbon" && ribbons.length === 0)}
          className="rounded-full border-gray-300"
        >
          <Plus className="size-3.5" aria-hidden="true" />
          Добавить блок
        </Button>
        {newType === "ribbon" && ribbons.length === 0 ? (
          <span className="text-xs text-gray-400">Сначала добавьте ленту в «Коллекциях»</span>
        ) : null}
      </div>

      {blocks.length === 0 ? (
        <p className="mt-4 rounded-lg border border-dashed border-gray-300 px-4 py-6 text-center text-sm text-gray-500">
          Блоков нет — на главной останется только фиксированная шапка.
        </p>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext items={blocks.map((block) => block.id)} strategy={verticalListSortingStrategy}>
            <ul className="mt-3 space-y-2">
              {blocks.map((block, index) => (
                <SortableTemplateRow
                  key={block.id}
                  block={block}
                  index={index}
                  ribbons={ribbons.map((ribbon) => ({
                    slug: ribbon.collectionSlug,
                    name: ribbon.name,
                  }))}
                  ribbonMissing={
                    block.type === "ribbon" &&
                    (!block.collectionSlug || !ribbonSlugs.has(block.collectionSlug))
                  }
                  onPatch={(value) => patch(block.id, value)}
                  onRemove={() => remove(block.id)}
                />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      )}
    </section>
  );
}

function SortableTemplateRow({
  block,
  index,
  ribbons,
  ribbonMissing,
  onPatch,
  onRemove,
}: {
  block: HomeBlock;
  index: number;
  ribbons: { slug: string; name: string }[];
  ribbonMissing: boolean;
  onPatch: (value: Partial<HomeBlock>) => void;
  onRemove: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: block.id,
  });

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 p-2",
        isDragging && "relative z-10 bg-white shadow-lg",
        ribbonMissing && "border-amber-300 bg-amber-50/40",
      )}
    >
      <button
        type="button"
        className="cursor-grab touch-none rounded-sm p-1 text-gray-400 transition-colors hover:text-gray-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/30 active:cursor-grabbing"
        aria-label={`Переместить блок ${BLOCK_LABELS[block.type]}`}
        {...attributes}
        {...listeners}
      >
        <GripVertical className="size-5" aria-hidden="true" />
      </button>

      <span className="w-5 text-xs font-semibold tabular-nums text-gray-300">{index + 1}</span>
      <span className="text-sm font-semibold text-gray-900">{BLOCK_LABELS[block.type]}</span>

      {block.type === "ribbon" ? (
        <Select
          value={block.collectionSlug ?? ""}
          onValueChange={(value) => onPatch({ collectionSlug: value })}
        >
          <SelectTrigger className="h-8 w-56 text-xs">
            <SelectValue placeholder="Выберите ленту" />
          </SelectTrigger>
          <SelectContent>
            {ribbons.map((ribbon) => (
              <SelectItem key={ribbon.slug} value={ribbon.slug}>
                {ribbon.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}

      {ribbonMissing ? (
        <span className="text-[11px] font-semibold text-amber-700">лента удалена из «Коллекций»</span>
      ) : null}

      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={onRemove}
        aria-label={`Удалить блок ${BLOCK_LABELS[block.type]}`}
        className="ml-auto size-7 rounded-full text-[#CC0000] hover:bg-[#FCE8E8] hover:text-[#A80000]"
      >
        <Trash2 className="size-3.5" aria-hidden="true" />
      </Button>
    </li>
  );
}
