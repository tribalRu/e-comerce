"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MessageCircle, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { orderStatusLabel } from "@/lib/order-status";
import { formatPrice } from "./utils";

type SupportAvailability = { enabled: boolean; available: boolean; scheduleText: string };

type SupportMessage = {
  id: string;
  author: "customer" | "admin";
  body: string;
  adminLabel: string | null;
  createdAt: string;
};

type SupportConversation = {
  id: string;
  status: "open" | "closed";
  orderNumber: string | null;
  createdAt: string;
  closedAt: string | null;
};

type ConversationResponse = {
  availability: SupportAvailability;
  viewer: { kind: "user" | "guest" };
  conversation: SupportConversation | null;
  messages: SupportMessage[];
};

type AccountOrder = {
  id: string;
  number: string;
  total: number;
  status: string;
  createdAt: string;
};

const POLL_AVAILABILITY_MS = 60_000;
const POLL_CONVERSATION_MS = 2_500;

function formatDate(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function formatOrderOption(order: AccountOrder): string {
  return `№${order.number} · ${formatDate(order.createdAt)} · ${orderStatusLabel(order.status)} · ${formatPrice(order.total)}`;
}

async function readJson<T>(res: Response): Promise<T | null> {
  return (await res.json().catch(() => null)) as T | null;
}

export function SupportWidget() {
  const [adminHidden, setAdminHidden] = useState(false);
  const [availability, setAvailability] = useState<SupportAvailability | null>(null);
  const [open, setOpen] = useState(false);
  const [loadingThread, setLoadingThread] = useState(false);
  const [viewerKind, setViewerKind] = useState<"user" | "guest">("guest");
  const [conversation, setConversation] = useState<SupportConversation | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [guestName, setGuestName] = useState("");
  const [guestContact, setGuestContact] = useState("");
  const [orders, setOrders] = useState<AccountOrder[] | null>(null);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState("none");
  const [sendError, setSendError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [pendingClientId, setPendingClientId] = useState<string | null>(null);

  const panelRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const threadAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setAdminHidden(new URLSearchParams(window.location.search).has("admin"));
  }, []);

  const applyAvailability = useCallback((next: SupportAvailability) => {
    setAvailability(next);
    if (!next.enabled) {
      setOpen(false);
    }
  }, []);

  const refreshAvailability = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetch("/api/support/availability", { cache: "no-store", signal });
      const data = await readJson<SupportAvailability>(res);
      if (!res.ok || !data) return;
      applyAvailability(data);
    } catch {
      // сеть/аборт: не ломаем виджет, попробуем на следующем тике
    }
  }, [applyAvailability]);

  useEffect(() => {
    if (adminHidden) return;
    const controller = new AbortController();
    void refreshAvailability(controller.signal);
    if (open) return;
    const timer = window.setInterval(() => {
      void refreshAvailability();
    }, POLL_AVAILABILITY_MS);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [adminHidden, open, refreshAvailability]);

  const loadThread = useCallback(async (opts?: { silent?: boolean }) => {
    threadAbortRef.current?.abort();
    const controller = new AbortController();
    threadAbortRef.current = controller;
    if (!opts?.silent) setLoadingThread(true);
    try {
      const res = await fetch("/api/support/conversation", { cache: "no-store", signal: controller.signal });
      const data = await readJson<ConversationResponse>(res);
      if (!res.ok || !data) return;
      applyAvailability(data.availability);
      setViewerKind(data.viewer.kind);
      setConversation(data.conversation);
      setMessages(data.messages);
    } catch {
      // аборт/сеть — оставляем текущее состояние
    } finally {
      if (threadAbortRef.current === controller) {
        threadAbortRef.current = null;
        if (!opts?.silent) setLoadingThread(false);
      }
    }
  }, [applyAvailability]);

  useEffect(() => {
    if (!open) return;
    void loadThread();
    return () => {
      threadAbortRef.current?.abort();
    };
  }, [open, loadThread]);

  useEffect(() => {
    if (!open) return;
    const tick = () => {
      if (document.visibilityState === "visible") void loadThread({ silent: true });
    };
    const timer = window.setInterval(tick, POLL_CONVERSATION_MS);
    const onVisibility = () => {
      if (document.visibilityState === "visible") void loadThread({ silent: true });
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [open, loadThread]);

  useEffect(() => {
    if (!open) return;
    closeButtonRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  useEffect(() => {
    if (!open || conversation || viewerKind !== "user" || orders !== null) return;
    const controller = new AbortController();
    fetch("/api/account/orders", { cache: "no-store", signal: controller.signal })
      .then(async (res) => {
        const data = await readJson<{ orders: AccountOrder[] }>(res);
        if (!res.ok || !data) throw new Error("orders");
        const sorted = [...data.orders]
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
          .slice(0, 10);
        setOrders(sorted);
        setOrdersError(null);
      })
      .catch((error: unknown) => {
        if ((error as { name?: string }).name === "AbortError") return;
        setOrdersError("Не удалось загрузить заказы");
        setOrders([]);
      });
    return () => controller.abort();
  }, [open, conversation, viewerKind, orders]);

  const resetToFirstMessage = () => {
    setConversation(null);
    setMessages([]);
    setDraft("");
    setSendError(null);
    setPendingClientId(null);
    setSelectedOrderId("none");
    setOrders(null);
    setOrdersError(null);
  };

  const canShow = !adminHidden && availability?.enabled === true;
  const isAvailable = availability?.available === true;

  const send = async () => {
    const body = draft.trim();
    if (!body || sending) return;
    if (!isAvailable) {
      await refreshAvailability();
      return;
    }

    const isFirst = !conversation;
    if (isFirst && viewerKind === "guest") {
      if (!guestName.trim()) {
        setSendError("Укажите имя");
        return;
      }
      if (!guestContact.trim()) {
        setSendError("Укажите email или телефон");
        return;
      }
    }

    const clientId = pendingClientId ?? crypto.randomUUID();
    setPendingClientId(clientId);
    setSending(true);
    setSendError(null);

    try {
      if (isFirst) {
        const payload: Record<string, string> = {
          body,
          clientId,
          sourcePage: window.location.pathname,
        };
        if (viewerKind === "guest") {
          payload.guestName = guestName.trim();
          const contact = guestContact.trim();
          if (contact.includes("@")) payload.contactEmail = contact;
          else payload.contactPhone = contact;
        } else if (selectedOrderId !== "none") {
          payload.orderId = selectedOrderId;
        }
        const res = await fetch("/api/support/conversations", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await readJson<{ conversation?: SupportConversation; messages?: SupportMessage[]; error?: string }>(res);
        if (res.status === 403) {
          await refreshAvailability();
          setSendError("Поддержка сейчас недоступна");
          return;
        }
        if (res.status === 429) {
          setSendError("Слишком много сообщений, попробуйте позже");
          return;
        }
        if (res.status === 503) {
          setSendError("Не удалось проверить заказ. Повторите или выберите общий вопрос");
          return;
        }
        if (!res.ok || !data?.conversation) {
          setSendError(data?.error ?? "Не удалось отправить сообщение");
          return;
        }
        setConversation(data.conversation);
        setMessages(data.messages ?? []);
        setDraft("");
        setPendingClientId(null);
        void loadThread({ silent: true });
        return;
      }

      const res = await fetch(`/api/support/conversations/${conversation.id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body, clientId }),
      });
      const data = await readJson<{ message?: SupportMessage; error?: string }>(res);
      if (res.status === 403) {
        await refreshAvailability();
        setSendError("Поддержка сейчас недоступна");
        return;
      }
      if (res.status === 409) {
        setSendError("Диалог закрыт");
        void loadThread({ silent: true });
        return;
      }
      if (res.status === 429) {
        setSendError("Слишком много сообщений, попробуйте позже");
        return;
      }
      if (!res.ok || !data?.message) {
        setSendError(data?.error ?? "Не удалось отправить сообщение");
        return;
      }
      setDraft("");
      setPendingClientId(null);
      void loadThread({ silent: true });
    } catch {
      setSendError("Не удалось отправить сообщение. Проверьте соединение и попробуйте ещё раз.");
    } finally {
      setSending(false);
    }
  };

  if (!canShow) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col items-end gap-3">
      {open ? (
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-label="Чат поддержки"
          className="flex h-[min(32rem,calc(100vh-7rem))] w-[min(24rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl"
        >
          <div className="flex items-start justify-between gap-3 border-b border-gray-100 bg-[#CC0000] px-4 py-3 text-white">
            <div>
              <p className="text-sm font-semibold">Поддержка</p>
              <p className="text-xs text-white/85">
                {conversation?.orderNumber ? `Заказ №${conversation.orderNumber}` : "Мы на связи"}
              </p>
            </div>
            <button
              ref={closeButtonRef}
              type="button"
              aria-label="Закрыть чат"
              className="rounded-md p-1 text-white/90 hover:bg-white/10 hover:text-white"
              onClick={() => setOpen(false)}
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto bg-gray-50 px-3 py-3">
            {loadingThread && messages.length === 0 ? (
              <p className="text-sm text-gray-500">Загрузка…</p>
            ) : null}

            {!conversation && !loadingThread ? (
              <div className="rounded-xl bg-white p-3 text-sm text-gray-700 shadow-sm">
                <p className="font-medium text-gray-900">Напишите нам</p>
                <p className="mt-1 text-xs text-gray-500">Обычно отвечаем в рабочее время.</p>
              </div>
            ) : null}

            {messages.map((message) => {
              const outgoing = message.author === "customer";
              return (
                <div key={message.id} className={`flex ${outgoing ? "justify-end" : "justify-start"}`}>
                  <div
                    className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm shadow-sm ${
                      outgoing
                        ? "rounded-br-md bg-[#CC0000] text-white"
                        : "rounded-bl-md bg-white text-gray-900"
                    }`}
                  >
                    {!outgoing ? (
                      <p className={`mb-1 text-[11px] font-medium ${outgoing ? "text-white/80" : "text-gray-500"}`}>
                        {message.adminLabel || "Поддержка"}
                      </p>
                    ) : null}
                    <p className="whitespace-pre-wrap break-words">{message.body}</p>
                    <p className={`mt-1 text-[10px] ${outgoing ? "text-white/75" : "text-gray-400"}`}>
                      {formatDate(message.createdAt)}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="border-t border-gray-100 bg-white p-3">
            {!isAvailable ? (
              <div className="space-y-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
                <p className="font-medium">Поддержка сейчас недоступна</p>
                <p className="text-amber-900/90">{availability?.scheduleText}</p>
              </div>
            ) : conversation?.status === "closed" ? (
              <div className="space-y-3">
                <p className="text-sm text-gray-600">Диалог закрыт</p>
                <Button type="button" variant="outline" className="w-full" onClick={resetToFirstMessage}>
                  Начать новый диалог
                </Button>
              </div>
            ) : (
              <div className="space-y-3">
                {!conversation ? (
                  <div className="space-y-2">
                    {viewerKind === "guest" ? (
                      <>
                        <input
                          value={guestName}
                          onChange={(e) => setGuestName(e.target.value)}
                          placeholder="Имя"
                          className="h-10 w-full rounded-md border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                          maxLength={100}
                          autoComplete="name"
                        />
                        <input
                          value={guestContact}
                          onChange={(e) => setGuestContact(e.target.value)}
                          placeholder="Email или телефон"
                          className="h-10 w-full rounded-md border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                          maxLength={200}
                          autoComplete="email"
                        />
                      </>
                    ) : (
                      <div className="space-y-1">
                        <label className="text-xs font-medium text-gray-600">Заказ (необязательно)</label>
                        <Select value={selectedOrderId} onValueChange={setSelectedOrderId}>
                          <SelectTrigger className="w-full">
                            <SelectValue placeholder="Общий вопрос" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="none">Общий вопрос</SelectItem>
                            {(orders ?? []).map((order) => (
                              <SelectItem key={order.id} value={order.id}>
                                {formatOrderOption(order)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {ordersError ? <p className="text-xs text-amber-700">{ordersError}</p> : null}
                      </div>
                    )}
                  </div>
                ) : null}

                <Textarea
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="Сообщение…"
                  className="min-h-20 max-h-40"
                  maxLength={2000}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void send();
                    }
                  }}
                />
                {sendError ? <p className="text-xs text-red-600">{sendError}</p> : null}
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] text-gray-400">Enter — отправить</p>
                  <Button type="button" onClick={() => void send()} disabled={sending || !draft.trim()}>
                    <Send className="h-4 w-4" />
                    {sending ? "Отправка…" : "Отправить"}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}

      <button
        type="button"
        aria-label="Открыть чат поддержки"
        className="flex h-14 w-14 items-center justify-center rounded-full bg-[#CC0000] text-white shadow-lg transition hover:bg-[#b30000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000] focus-visible:ring-offset-2"
        onClick={() => setOpen((v) => !v)}
      >
        {open ? <X className="h-6 w-6" /> : <MessageCircle className="h-6 w-6" />}
      </button>
    </div>
  );
}
