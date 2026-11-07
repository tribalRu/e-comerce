"use client";

// Раздел «Функционал» админ-панели: переключатели функционала витрины —
// PUT /api/settings { features: { … } }, применяются мгновенно: на витрине
// скрываются кнопка корзины и «Добавить в корзину», ИИ-помощник, голосовой
// поиск, личный кабинет.
// Редактор баннеров — отдельный пункт меню «Баннеры» (banners-tab.tsx);
// ранее обе группы жили вместе во вкладке «Функционал и баннеры».

import { useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import type { SiteFeatures, SiteSettings } from "../types";

const FEATURE_ROWS: { key: keyof SiteFeatures; title: string; desc: string }[] = [
  {
    key: "cart",
    title: "Корзина и оформление заказов",
    desc: "Кнопка корзины в шапке, «В корзину» в каталоге и «Добавить в корзину» на странице товара",
  },
  {
    key: "aiAssistant",
    title: "ИИ-помощник «Спроси КуклаМаркет»",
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
    </section>
  );
}
