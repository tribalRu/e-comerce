"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { SupportConversation } from "./support-conversation";

type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

type SupportScheduleDay = { enabled: boolean; start: string; end: string };
type SupportSchedule = { timezone: "Europe/Moscow"; days: Record<Weekday, SupportScheduleDay> };
type SupportSettings = {
  enabled: boolean;
  schedule: SupportSchedule;
  scheduleText: string;
  available: boolean;
};

type SupportMessageView = {
  id: string;
  author: "customer" | "admin";
  body: string;
  adminLabel: string;
  createdAt: string;
};

type SupportConversationListItem = {
  id: string;
  status: "open" | "closed";
  orderNumber: string | null;
  createdAt: string;
  closedAt: string | null;
  guestName: string;
  contactEmail: string;
  contactPhone: string;
  sourcePage: string;
  adminUnread: number;
  lastMessage: SupportMessageView | null;
};

const WEEKDAYS: { key: Weekday; label: string }[] = [
  { key: "mon", label: "Пн" },
  { key: "tue", label: "Вт" },
  { key: "wed", label: "Ср" },
  { key: "thu", label: "Чт" },
  { key: "fri", label: "Пт" },
  { key: "sat", label: "Сб" },
  { key: "sun", label: "Вс" },
];

const POLL_MS = 4000;

function defaultSchedule(): SupportSchedule {
  return {
    timezone: "Europe/Moscow",
    days: {
      mon: { enabled: true, start: "10:00", end: "19:00" },
      tue: { enabled: true, start: "10:00", end: "19:00" },
      wed: { enabled: true, start: "10:00", end: "19:00" },
      thu: { enabled: true, start: "10:00", end: "19:00" },
      fri: { enabled: true, start: "10:00", end: "19:00" },
      sat: { enabled: false, start: "10:00", end: "19:00" },
      sun: { enabled: false, start: "10:00", end: "19:00" },
    },
  };
}

function formatDate(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function conversationTitle(item: SupportConversationListItem): string {
  if (item.orderNumber) return `Заказ №${item.orderNumber}`;
  if (item.guestName) return item.guestName;
  return "Гость";
}

function previewText(item: SupportConversationListItem): string {
  const last = item.lastMessage;
  if (!last) return "Нет сообщений";
  const prefix = last.author === "admin" ? "Вы: " : "";
  const body = last.body.replace(/\s+/g, " ").trim();
  return prefix + (body.length > 70 ? `${body.slice(0, 70)}…` : body);
}

async function readJson<T>(res: Response): Promise<T | null> {
  return (await res.json().catch(() => null)) as T | null;
}

export function SupportTab() {
  const [settings, setSettings] = useState<SupportSettings | null>(null);
  const [settingsDraftEnabled, setSettingsDraftEnabled] = useState(false);
  const [settingsDraftSchedule, setSettingsDraftSchedule] = useState<SupportSchedule>(defaultSchedule());
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [settingsSaving, setSettingsSaving] = useState(false);

  const [filter, setFilter] = useState<"open" | "all">("open");
  const [items, setItems] = useState<SupportConversationListItem[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileShowThread, setMobileShowThread] = useState(false);
  const [deepLinkNotice, setDeepLinkNotice] = useState<string | null>(null);

  const listAbortRef = useRef<AbortController | null>(null);
  const selectedIdRef = useRef<string | null>(null);

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  const loadSettings = useCallback(async () => {
    setSettingsLoading(true);
    setSettingsError(null);
    try {
      const res = await fetch("/api/admin/support/settings", { cache: "no-store" });
      const data = await readJson<SupportSettings & { error?: string }>(res);
      if (!res.ok || !data || !("schedule" in data)) {
        setSettingsError(data?.error ?? "Не удалось загрузить настройки");
        return;
      }
      setSettings(data);
      setSettingsDraftEnabled(data.enabled);
      setSettingsDraftSchedule(data.schedule);
    } catch {
      setSettingsError("Не удалось загрузить настройки");
    } finally {
      setSettingsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const loadList = useCallback(async (opts?: { silent?: boolean }) => {
    listAbortRef.current?.abort();
    const controller = new AbortController();
    listAbortRef.current = controller;
    if (!opts?.silent) setListError(null);
    try {
      const res = await fetch(`/api/admin/support/conversations?status=${filter}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      const data = await readJson<{ items?: SupportConversationListItem[]; error?: string }>(res);
      if (!res.ok || !data?.items) {
        if (!opts?.silent) setListError(data?.error ?? "Не удалось загрузить диалоги");
        return;
      }
      setItems(data.items);
      setListError(null);
      const current = selectedIdRef.current;
      if (current) {
        if (data.items.some((item) => item.id === current)) {
          setDeepLinkNotice((prev) => (prev === "Диалог не найден" ? prev : null));
        } else {
          // вне текущего фильтра: detail проверяется по deep-link; заметка показывается по состоянию ниже
        }
      }
    } catch (err) {
      if ((err as { name?: string }).name === "AbortError") return;
      if (!opts?.silent) setListError("Не удалось загрузить диалоги");
    } finally {
      if (listAbortRef.current === controller) listAbortRef.current = null;
    }
  }, [filter]);

  useEffect(() => {
    void loadList();
    return () => {
      listAbortRef.current?.abort();
    };
  }, [loadList]);

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") void loadList({ silent: true });
    };
    const timer = window.setInterval(tick, POLL_MS);
    const onVisibility = () => {
      if (document.visibilityState === "visible") void loadList({ silent: true });
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [loadList]);

  useEffect(() => {
    const hash = window.location.hash;
    if (!hash.startsWith("#support-")) return;
    const id = hash.slice("#support-".length).trim();
    if (!id) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await fetch(`/api/admin/support/conversations/${encodeURIComponent(id)}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (res.status === 404) {
          if (controller.signal.aborted) return;
          setSelectedId(null);
          setMobileShowThread(false);
          setDeepLinkNotice("Диалог не найден");
          return;
        }
        const data = await readJson<{ conversation?: { id: string } }>(res);
        if (!res.ok || !data?.conversation) {
          if (controller.signal.aborted) return;
          setDeepLinkNotice("Не удалось открыть диалог по ссылке");
          return;
        }
        if (controller.signal.aborted) return;
        setSelectedId(id);
        setMobileShowThread(true);
        setDeepLinkNotice(null);
      } catch (err) {
        if ((err as { name?: string }).name === "AbortError") return;
        setDeepLinkNotice("Не удалось открыть диалог по ссылке");
      }
    })();
    return () => controller.abort();
  }, []);

  const saveSettings = async () => {
    setSettingsError(null);
    for (const { key, label } of WEEKDAYS) {
      const day = settingsDraftSchedule.days[key];
      if (day.enabled && day.start >= day.end) {
        setSettingsError(`${label}: время начала должно быть раньше времени окончания`);
        return;
      }
    }
    setSettingsSaving(true);
    try {
      const res = await fetch("/api/admin/support/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: settingsDraftEnabled, schedule: settingsDraftSchedule }),
      });
      const data = await readJson<SupportSettings & { error?: string }>(res);
      if (!res.ok || !data || !("schedule" in data)) {
        setSettingsError(data?.error ?? "Не удалось сохранить настройки");
        return;
      }
      setSettings(data);
      setSettingsDraftEnabled(data.enabled);
      setSettingsDraftSchedule(data.schedule);
    } catch {
      setSettingsError("Не удалось сохранить настройки");
    } finally {
      setSettingsSaving(false);
    }
  };

  const updateDay = (key: Weekday, patch: Partial<SupportScheduleDay>) => {
    setSettingsDraftSchedule((prev) => ({
      ...prev,
      days: { ...prev.days, [key]: { ...prev.days[key], ...patch } },
    }));
  };

  const onConversationChanged = useCallback(() => {
    void loadList({ silent: true });
  }, [loadList]);

  const selectedItem = items?.find((item) => item.id === selectedId) ?? null;

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-gray-200 bg-white p-4 sm:p-5">
        <h2 className="text-base font-bold text-gray-900">Настройки чата</h2>
        <p className="mt-1 text-xs text-gray-500">
          Время работы и доступность виджета поддержки на витрине.
        </p>

        {settingsLoading && !settings ? (
          <p className="mt-4 flex items-center gap-2 text-sm text-gray-500">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            Загружаем настройки…
          </p>
        ) : (
          <div className="mt-4 space-y-4">
            <label className="flex items-center gap-2 text-sm text-gray-800">
              <input
                type="checkbox"
                checked={settingsDraftEnabled}
                onChange={(e) => setSettingsDraftEnabled(e.target.checked)}
                className="size-4 rounded border-gray-300 text-[#CC0000] focus:ring-[#CC0000]/30"
              />
              Чат поддержки включён
            </label>

            <div className="space-y-2">
              {WEEKDAYS.map(({ key, label }) => {
                const day = settingsDraftSchedule.days[key];
                const isOff = !day.enabled;
                return (
                  <div key={key} className="flex flex-wrap items-center gap-2 sm:gap-3">
                    <span className="w-8 text-sm font-medium text-gray-700">{label}</span>
                    <label className="flex items-center gap-1.5 text-xs text-gray-600">
                      <input
                        type="checkbox"
                        checked={isOff}
                        onChange={(e) => updateDay(key, { enabled: !e.target.checked })}
                        className="size-3.5 rounded border-gray-300 text-[#CC0000] focus:ring-[#CC0000]/30"
                      />
                      Выходной
                    </label>
                    <input
                      type="time"
                      value={day.start}
                      onChange={(e) => updateDay(key, { start: e.target.value })}
                      disabled={isOff}
                      className="h-9 rounded-md border border-gray-200 bg-white px-2 text-sm disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-gray-400"
                      aria-label={`${label} начало`}
                    />
                    <span className="text-xs text-gray-400">—</span>
                    <input
                      type="time"
                      value={day.end}
                      onChange={(e) => updateDay(key, { end: e.target.value })}
                      disabled={isOff}
                      className="h-9 rounded-md border border-gray-200 bg-white px-2 text-sm disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-gray-400"
                      aria-label={`${label} конец`}
                    />
                  </div>
                );
              })}
            </div>

            {settings ? (
              <div className="rounded-lg bg-[#FAFAFA] px-3 py-2 text-xs text-gray-600">
                <p>
                  Сейчас:{" "}
                  <span className={settings.available ? "font-semibold text-emerald-700" : "font-semibold text-gray-700"}>
                    {settings.available ? "доступен" : "недоступен"}
                  </span>
                </p>
                <p className="mt-0.5">Расписание: {settings.scheduleText}</p>
              </div>
            ) : null}

            {settingsError ? <p className="text-xs text-[#A80000]">{settingsError}</p> : null}

            <Button
              type="button"
              onClick={() => void saveSettings()}
              disabled={settingsSaving || settingsLoading}
              className="rounded-full bg-[#CC0000] text-white hover:bg-[#A80000]"
            >
              {settingsSaving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              {settingsSaving ? "Сохраняем…" : "Сохранить"}
            </Button>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-gray-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 px-4 py-3">
          <div>
            <h2 className="text-base font-bold text-gray-900">Диалоги</h2>
            <p className="mt-0.5 text-xs text-gray-500">Сообщения покупателей и ответы поддержки.</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-full bg-[#F0F0F0] p-1" role="group" aria-label="Фильтр диалогов">
              {([
                { value: "open", label: "Открытые" },
                { value: "all", label: "Все" },
              ] as const).map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setFilter(option.value)}
                  aria-pressed={filter === option.value}
                  className={cn(
                    "rounded-full px-3 py-1.5 text-xs font-semibold transition-colors",
                    filter === option.value ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-800",
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void loadList()}
              className="rounded-full"
            >
              <RefreshCw className="size-3.5" aria-hidden="true" />
              Обновить
            </Button>
          </div>
        </div>

        {listError ? <p className="px-4 py-3 text-sm text-[#A80000]">{listError}</p> : null}
        {deepLinkNotice ? <p className="px-4 py-2 text-sm text-amber-700">{deepLinkNotice}</p> : null}

        <div className="grid min-h-[420px] lg:grid-cols-[320px_minmax(0,1fr)]">
          <div className={cn("border-gray-100 lg:border-r", mobileShowThread ? "hidden lg:block" : "block")}>
            {items === null ? (
              <p className="flex items-center gap-2 px-4 py-6 text-sm text-gray-500">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                Загружаем диалоги…
              </p>
            ) : items.length === 0 ? (
              <p className="px-4 py-6 text-sm text-gray-500">Диалогов пока нет.</p>
            ) : (
              <ul className="max-h-[560px] divide-y divide-gray-100 overflow-y-auto">
                {items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(item.id);
                        setMobileShowThread(true);
                      }}
                      className={cn(
                        "flex w-full flex-col gap-1 px-4 py-3 text-left transition-colors hover:bg-gray-50",
                        selectedId === item.id && "bg-[#FFF8F8]",
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate text-sm font-semibold text-gray-900">
                          {conversationTitle(item)}
                        </span>
                        <span className="shrink-0 text-[11px] text-gray-400">
                          {formatDate(item.lastMessage?.createdAt ?? item.createdAt)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate text-xs text-gray-500">{previewText(item)}</span>
                        {item.adminUnread > 0 ? (
                          <span className="inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-[#CC0000] px-1.5 py-0.5 text-[10px] font-bold text-white">
                            {item.adminUnread}
                          </span>
                        ) : item.status === "closed" ? (
                          <span className="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-semibold text-gray-500">
                            закрыт
                          </span>
                        ) : null}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className={cn("min-w-0", mobileShowThread ? "block" : "hidden lg:block")}>
            {selectedId ? (
              <div className="flex h-full flex-col">
                <div className="border-b border-gray-100 px-4 py-2 lg:hidden">
                  <button
                    type="button"
                    onClick={() => setMobileShowThread(false)}
                    className="text-sm font-medium text-[#CC0000]"
                  >
                    ← К списку диалогов
                  </button>
                </div>
                {selectedId && items && !items.some((item) => item.id === selectedId) ? (
                  <p className="px-4 pt-3 text-xs text-amber-700">
                    Диалог открыт по ссылке и может быть вне текущего фильтра.
                  </p>
                ) : null}
                <SupportConversation conversationId={selectedId} onChanged={onConversationChanged} />
              </div>
            ) : (
              <div className="flex h-full min-h-[240px] items-center justify-center px-6 text-center text-sm text-gray-500">
                Выберите диалог слева.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
