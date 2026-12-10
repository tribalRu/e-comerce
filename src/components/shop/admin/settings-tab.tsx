"use client";

// Раздел «Функционал» админ-панели: переключатели функционала витрины —
// PUT /api/settings { features: { … } }, применяются мгновенно: на витрине
// скрываются кнопка корзины и «Добавить в корзину», ИИ-помощник, голосовой
// поиск, личный кабинет.
// Редактор баннеров — отдельный пункт меню «Баннеры» (banners-tab.tsx);
// ранее обе группы жили вместе во вкладке «Функционал и баннеры».

import { useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Plus, Trash2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { normalizeProductFormTemplates, SPEC_LABELS } from "../types";
import type { ProductFormTemplate, SiteFeatures, SiteSettings } from "../types";

const FEATURE_ROWS: { key: keyof SiteFeatures; title: string; desc: string }[] = [
  {
    key: "cart",
    title: "Корзина и оформление заказов",
    desc: "Кнопка корзины в шапке, «В корзину» в каталоге и «Добавить в корзину» на странице товара",
  },
  {
    key: "deliveryProgress",
    title: "Бесплатная доставка",
    desc: "Бесплатная доставка курьером от порога и полоса прогресса в корзине; выключено — доставка всегда по тарифу",
  },
  {
    key: "aiAssistant",
    title: "ИИ-помощник «Спроси у Zeta»",
    desc: "Кнопка в шапке рядом со строкой поиска",
  },
  {
    key: "voiceSearch",
    title: "Голосовой поиск",
    desc: "Иконка микрофона в строке поиска",
  },
  {
    key: "account",
    title: "Личный кабинет",
    desc: "Кнопка аккаунта «Привет, гость» в шапке",
  },
];

interface StoreSettingsTabProps {
  settings: SiteSettings | null;
  /** перечитать настройки после успешного сохранения */
  onSaved: () => void;
}

export function StoreSettingsTab({ settings, onSaved }: StoreSettingsTabProps) {
  // Пока настройки не загрузились — скелетон. Редактор монтируется только с
  // готовыми данными, поэтому начальное состояние формы берётся из props без
  // синхронизации через эффект (и правки не сбрасываются при перечитывании).
  if (!settings) {
    return (
      <div className="space-y-3">
        {Array.from({ length: 5 }, (_, index) => (
          <Skeleton key={index} className="h-16 w-full rounded-xl" />
        ))}
      </div>
    );
  }
  return <StoreSettingsEditor settings={settings} onSaved={onSaved} />;
}

function StoreSettingsEditor({
  settings,
  onSaved,
}: {
  settings: SiteSettings;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const [features, setFeatures] = useState<SiteFeatures>(settings.features);
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  // Надбавка за транспортную коробку (шиппер), ₽ за единицу
  const [shipperSurcharge, setShipperSurcharge] = useState(
    String(settings.shipperSurcharge ?? 0),
  );
  const [savingShipper, setSavingShipper] = useState(false);

  // Шаблоны формы товара: наборы полей и привязка к брендам
  const [formTemplates, setFormTemplates] = useState<ProductFormTemplate[]>(
    () => normalizeProductFormTemplates(settings).templates,
  );
  const [brandTemplates, setBrandTemplates] = useState<Record<string, string>>(
    () => normalizeProductFormTemplates(settings).brandTemplates,
  );
  const [savingTemplates, setSavingTemplates] = useState(false);
  // Модалка выбора полей: какой шаблон редактируем и поиск по полям
  const [fieldsTargetId, setFieldsTargetId] = useState<string | null>(null);
  const [fieldsSearch, setFieldsSearch] = useState("");

  const templateTarget = formTemplates.find((entry) => entry.id === fieldsTargetId) ?? null;
  const filteredTemplateFields = Object.entries(SPEC_LABELS).filter(([, label]) =>
    label.toLowerCase().includes(fieldsSearch.trim().toLowerCase()),
  );
  const patchTemplateFields = (templateId: string, update: (fields: string[]) => string[]) => {
    setFormTemplates((current) =>
      current.map((entry) =>
        entry.id === templateId ? { ...entry, fields: update(entry.fields) } : entry,
      ),
    );
  };

  const saveFormTemplates = async () => {
    setSavingTemplates(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productFormTemplates: { templates: formTemplates, brandTemplates },
        }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) throw new Error(data?.error ?? "Не удалось сохранить");
      toast({ title: "Шаблоны сохранены" });
      onSaved();
    } catch (error) {
      toast({
        title: "Не удалось сохранить шаблоны",
        description: error instanceof Error ? error.message : "Попробуйте ещё раз",
        variant: "destructive",
      });
    } finally {
      setSavingTemplates(false);
    }
  };

  const saveShipperSurcharge = async () => {
    const value = Number(shipperSurcharge);
    if (!Number.isInteger(value) || value < 0 || value > 100_000) {
      toast({
        title: "Некорректная надбавка",
        description: "Целое число ₽ от 0 до 100 000",
      });
      return;
    }
    setSavingShipper(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shipperSurcharge: value }),
      });
      if (!res.ok) throw new Error("bad response");
      const data = (await res.json()) as SiteSettings;
      setShipperSurcharge(String(data.shipperSurcharge ?? 0));
      toast({ title: "Сохранено", description: "Надбавка за шиппер обновлена" });
      onSaved();
    } catch {
      toast({ title: "Не сохранилось", description: "Попробуйте ещё раз", variant: "destructive" });
    } finally {
      setSavingShipper(false);
    }
  };

  const toggleFeature = async (key: keyof SiteFeatures, value: boolean, title: string) => {
    const previous = features;
    setFeatures({ ...features, [key]: value });
    setPendingKey(key);
    try {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ features: { [key]: value } }),
      });
      if (!res.ok) throw new Error("bad response");
      // Ответ сервера — истина: синхронизируем все флаги разом (при быстрых
      // последовательных переключениях замыкание может быть устаревшим)
      const data = (await res.json()) as SiteSettings;
      setFeatures(data.features);
      toast({
        title: value ? "Функция включена" : "Функция выключена",
        description: `${title} — уже ${value ? "видна" : "скрыта"} на витрине`,
      });
      onSaved();
    } catch {
      setFeatures(previous);
      toast({ title: "Не получилось", description: "Попробуйте ещё раз", variant: "destructive" });
    } finally {
      setPendingKey(null);
    }
  };

  return (
    <section
      aria-label="Функционал витрины"
      className="rounded-xl border border-gray-200 bg-white p-5"
    >
      <h2 className="text-base font-extrabold text-gray-900">Функционал витрины</h2>
      <p className="mt-1 text-xs text-gray-500">
        Выключенные функции сразу исчезают с главной страницы и страницы товара
      </p>
      <ul className="mt-3 grid gap-x-8 sm:grid-cols-2">
        {FEATURE_ROWS.map((row) => (
          <li
            key={row.key}
            className="flex items-center justify-between gap-4 border-b border-gray-100 py-3.5 last:border-b-0"
          >
            <div className="min-w-0">
              <p className="text-sm font-semibold text-gray-900">{row.title}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-gray-500">{row.desc}</p>
            </div>
            <Switch
              checked={features[row.key]}
              disabled={pendingKey === row.key}
              onCheckedChange={(value) => void toggleFeature(row.key, value, row.title)}
              aria-label={row.title}
            />
          </li>
        ))}
      </ul>
      {!features.cart && (
        <p
          className="mt-3 rounded-lg bg-[#FCE8E8] px-3.5 py-2.5 text-xs font-semibold text-[#CC0000]"
          role="status"
        >
          Корзина выключена: покупатели пока не могут добавлять товары и оформлять заказы
        </p>
      )}

      {/* Шиппер: надбавка за транспортную коробку */}
      <div className="mt-5 border-t border-gray-100 pt-4">
        <p className="text-sm font-semibold text-gray-900">Шиппер (транспортная коробка)</p>
        <p className="mt-0.5 text-xs leading-relaxed text-gray-500">
          Надбавка к цене позиции за единицу, ₽. Видна покупателю в корзине у товаров
          с шиппером. Пока не подключены тарифы перевозчика, это фиксированная сумма.
        </p>
        <div className="mt-2 flex items-center gap-2">
          <Input
            type="number"
            min={0}
            max={100_000}
            value={shipperSurcharge}
            onChange={(event) => setShipperSurcharge(event.target.value)}
            className="w-40"
            aria-label="Надбавка за шиппер, ₽"
          />
          <Button
            type="button"
            variant="outline"
            disabled={savingShipper}
            onClick={() => void saveShipperSurcharge()}
          >
            {savingShipper ? "Сохраняем…" : "Сохранить"}
          </Button>
        </div>
      </div>

      {/* Шаблоны формы товара: какие поля показывать для бренда */}
      <div className="mt-5 border-t border-gray-100 pt-4">
        <div className="flex flex-wrap items-start gap-2">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-gray-900">Шаблоны формы товара</p>
            <p className="mt-0.5 text-xs leading-relaxed text-gray-500">
              Наборы полей для брендов: в карточке товара показываются только выбранные.
              Без шаблона видны все поля.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="ml-auto rounded-full border-gray-300"
            onClick={() =>
              setFormTemplates((current) => [
                ...current,
                {
                  id: `template-${Date.now().toString(36)}`,
                  name: "Новый шаблон",
                  fields: [],
                },
              ])
            }
          >
            <Plus className="size-3.5" aria-hidden="true" />
            Добавить шаблон
          </Button>
        </div>

        {formTemplates.length === 0 ? (
          <p className="mt-3 rounded-lg border border-dashed border-gray-300 px-4 py-5 text-center text-xs text-gray-500">
            Шаблонов нет — форма товара показывает все поля.
          </p>
        ) : (
          <ul className="mt-3 space-y-3">
            {formTemplates.map((template) => {
              const boundBrand =
                Object.entries(brandTemplates).find(([, id]) => id === template.id)?.[0] ?? "";
              return (
                <li key={template.id} className="rounded-lg border border-gray-200 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      value={template.name}
                      maxLength={60}
                      aria-label="Название шаблона"
                      className="h-8 w-56"
                      onChange={(event) =>
                        setFormTemplates((current) =>
                          current.map((entry) =>
                            entry.id === template.id
                              ? { ...entry, name: event.target.value }
                              : entry,
                          ),
                        )
                      }
                    />
                    <Input
                      value={boundBrand}
                      placeholder="Бренд (например, Defa Lucy)"
                      aria-label="Бренд для шаблона"
                      className="h-8 w-56"
                      maxLength={80}
                      onChange={(event) => {
                        const brand = event.target.value;
                        setBrandTemplates((current) => {
                          const next: Record<string, string> = {};
                          for (const [key, id] of Object.entries(current)) {
                            if (id !== template.id && key !== brand) next[key] = id;
                          }
                          if (brand.trim()) next[brand.trim()] = template.id;
                          return next;
                        });
                      }}
                    />
                    <span className="text-xs text-gray-400">
                      полей: {template.fields.length}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="Удалить шаблон"
                      className="ml-auto size-7 rounded-full text-[#CC0000] hover:bg-[#FCE8E8]"
                      onClick={() => {
                        setFormTemplates((current) =>
                          current.filter((entry) => entry.id !== template.id),
                        );
                        setBrandTemplates((current) =>
                          Object.fromEntries(
                            Object.entries(current).filter(([, id]) => id !== template.id),
                          ),
                        );
                      }}
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </Button>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="rounded-full border-gray-300"
                      onClick={() => setFieldsTargetId(template.id)}
                    >
                      Выбрать поля ({template.fields.length})
                    </Button>
                    <span className="min-w-0 truncate text-xs text-gray-400">
                      {template.fields.length === 0
                        ? "Пока пусто — все поля скрыты"
                        : template.fields
                            .slice(0, 4)
                            .map((field) => (SPEC_LABELS as Record<string, string>)[field] ?? field)
                            .join(" · ") + (template.fields.length > 4 ? " …" : "")}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={savingTemplates}
          className="mt-2 rounded-full"
          onClick={() => void saveFormTemplates()}
        >
          {savingTemplates ? "Сохраняем…" : "Сохранить шаблоны"}
        </Button>
      </div>

      {/* Модалка выбора полей шаблона: крупный список с поиском */}
      <Dialog
        open={fieldsTargetId !== null}
        onOpenChange={(open) => {
          if (!open) {
            setFieldsTargetId(null);
            setFieldsSearch("");
          }
        }}
      >
        <DialogContent className="flex max-h-[85vh] flex-col overflow-hidden sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Поля шаблона «{templateTarget?.name ?? ""}»</DialogTitle>
            <DialogDescription>
              Отметьте поля, которые будут видны в карточке товара этого бренда. Остальные
              останутся в базе и поиске, но не покажутся при заполнении.
            </DialogDescription>
          </DialogHeader>

          <Input
            value={fieldsSearch}
            onChange={(event) => setFieldsSearch(event.target.value)}
            placeholder="Найти поле…"
            className="h-9"
            aria-label="Поиск поля"
          />

          <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 rounded-full"
              onClick={() => {
                if (!templateTarget) return;
                const filtered = filteredTemplateFields.map(([field]) => field);
                patchTemplateFields(templateTarget.id, (fields) => [
                  ...new Set([...fields, ...filtered]),
                ]);
              }}
            >
              Выбрать все
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 rounded-full"
              onClick={() => {
                if (!templateTarget) return;
                const filtered = new Set(filteredTemplateFields.map(([field]) => field));
                patchTemplateFields(templateTarget.id, (fields) =>
                  fields.filter((field) => !filtered.has(field)),
                );
              }}
            >
              Снять все
            </Button>
            <span className="ml-auto">отмечено: {templateTarget?.fields.length ?? 0}</span>
          </div>

          <div className="thin-scrollbar grid flex-1 grid-cols-1 gap-x-6 gap-y-1.5 overflow-y-auto py-1 sm:grid-cols-2">
            {filteredTemplateFields.map(([field, label]) => (
              <label
                key={field}
                className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-gray-700 transition-colors hover:bg-gray-50"
              >
                <input
                  type="checkbox"
                  checked={templateTarget?.fields.includes(field) ?? false}
                  onChange={() => {
                    if (!templateTarget) return;
                    patchTemplateFields(templateTarget.id, (fields) =>
                      fields.includes(field)
                        ? fields.filter((item) => item !== field)
                        : [...fields, field],
                    );
                  }}
                  className="size-4 accent-[#CC0000]"
                />
                {label}
              </label>
            ))}
            {filteredTemplateFields.length === 0 ? (
              <p className="col-span-full py-6 text-center text-sm text-gray-400">
                Ничего не найдено
              </p>
            ) : null}
          </div>

          <DialogFooter>
            <Button
              type="button"
              className="rounded-full bg-[#CC0000] text-white hover:bg-[#A80000]"
              onClick={() => setFieldsTargetId(null)}
            >
              Готово
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
