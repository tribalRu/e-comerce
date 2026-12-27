"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { formatPrice } from "../utils";

type ConversationStatus = "open" | "closed";

type SupportMessage = {
  id: string;
  author: "customer" | "admin";
  body: string;
  adminLabel: string;
  createdAt: string;
};

type SupportOrderSummary = {
  id: string;
  number: string;
  status: string;
  total: number;
  createdAt: string;
  items: { name: string; quantity: number }[];
};

type SupportConversationDetail = {
  id: string;
  status: ConversationStatus;
  orderNumber: string | null;
  createdAt: string;
  closedAt: string | null;
  guestName: string;
  contactEmail: string;
  contactPhone: string;
  sourcePage: string;
};

type DetailResponse = {
  conversation: SupportConversationDetail;
  messages: SupportMessage[];
  order: SupportOrderSummary | null;
  orderUnavailable: boolean;
};

interface SupportConversationProps {
  conversationId: string;
  onChanged: () => void;
}

const POLL_MS = 2500;

function formatDate(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function statusLabel(status: string): string {
  const map: Record<string, string> = {
    new: "Новый",
    processing: "В обработке",
    shipped: "Отправлен",
    delivered: "Доставлен",
    cancelled: "Отменён",
  };
  return map[status] ?? status;
}

async function readJson<T>(res: Response): Promise<T | null> {
  return (await res.json().catch(() => null)) as T | null;
}

export function SupportConversation({ conversationId, onChanged }: SupportConversationProps) {
  const [data, setData] = useState<DetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);
  const [pendingClientId, setPendingClientId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const onChangedRef = useRef(onChanged);
  const markedReadRef = useRef<string | null>(null);

  useEffect(() => {
    onChangedRef.current = onChanged;
  }, [onChanged]);

  const load = useCallback(
    async (opts?: { silent?: boolean }) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      if (!opts?.silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const res = await fetch(`/api/admin/support/conversations/${conversationId}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const body = await readJson<DetailResponse & { error?: string }>(res);
        if (controller.signal.aborted) return;
        if (!res.ok || !body || !("conversation" in body)) {
          if (!opts?.silent) setError(body?.error ?? "Не удалось загрузить диалог");
          return;
        }
        if (body.conversation.id !== conversationId) return;
        setData(body);
        setError(null);
      } catch (err) {
        if ((err as { name?: string }).name === "AbortError") return;
        if (!opts?.silent) setError("Не удалось загрузить диалог");
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          if (!opts?.silent) setLoading(false);
        }
      }
    },
    [conversationId],
  );

  useEffect(() => {
    setData(null);
    setDraft("");
    setSendError(null);
    setPendingClientId(null);
    markedReadRef.current = null;
    void load();
    return () => {
      abortRef.current?.abort();
    };
  }, [conversationId, load]);

  useEffect(() => {
    if (!data || markedReadRef.current === conversationId) return;
    markedReadRef.current = conversationId;
    void fetch(`/api/admin/support/conversations/${conversationId}/read`, {
      method: "POST",
    }).then(() => {
      onChangedRef.current();
    }).catch(() => {
      // непрочитанное сбросится при следующем открытии
    });
  }, [data, conversationId]);

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") void load({ silent: true });
    };
    const timer = window.setInterval(tick, POLL_MS);
    const onVisibility = () => {
      if (document.visibilityState === "visible") void load({ silent: true });
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [load]);

  const send = async () => {
    const body = draft.trim();
    if (!body || sending) return;
    if (body.length > 4000) {
      setSendError("Сообщение слишком длинное (максимум 4000 символов)");
      return;
    }
    const clientId = pendingClientId ?? crypto.randomUUID();
    setPendingClientId(clientId);
    setSending(true);
    setSendError(null);
    try {
      const res = await fetch(`/api/admin/support/conversations/${conversationId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body, clientId }),
      });
      const payload = await readJson<{ error?: string }>(res);
      if (res.status === 409) {
        setSendError("Диалог закрыт");
        setPendingClientId(null);
        void load({ silent: true });
        return;
      }
      if (!res.ok) {
        setSendError(payload?.error ?? "Не удалось отправить сообщение");
        return;
      }
      setDraft("");
      setPendingClientId(null);
      await load({ silent: true });
      onChangedRef.current();
    } catch {
      setSendError("Не удалось отправить сообщение. Проверьте соединение и попробуйте ещё раз.");
    } finally {
      setSending(false);
    }
  };

  const toggleStatus = async () => {
    if (!data || statusBusy) return;
    const nextStatus: ConversationStatus = data.conversation.status === "open" ? "closed" : "open";
    setStatusBusy(true);
    setSendError(null);
    try {
      const res = await fetch(`/api/admin/support/conversations/${conversationId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const payload = await readJson<{ error?: string }>(res);
      if (!res.ok) {
        setSendError(payload?.error ?? "Не удалось изменить статус");
        return;
      }
      await load({ silent: true });
      onChangedRef.current();
    } catch {
      setSendError("Не удалось изменить статус");
    } finally {
      setStatusBusy(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="flex items-center gap-2 p-6 text-sm text-gray-500">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        Загружаем диалог…
      </div>
    );
  }

  if (error && !data) {
    return <p className="p-6 text-sm text-[#A80000]">{error}</p>;
  }

  if (!data) return null;

  const { conversation, messages, order, orderUnavailable } = data;
  const isClosed = conversation.status === "closed";

  return (
    <div className="flex min-h-[420px] flex-col">
      <div className="border-b border-gray-100 px-4 py-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-bold text-gray-900">
              {conversation.orderNumber ? `Заказ №${conversation.orderNumber}` : conversation.guestName || "Гость"}
            </p>
            <p className="mt-0.5 text-xs text-gray-500">
              {conversation.guestName ? `Имя: ${conversation.guestName}` : "Имя не указано"}
              {conversation.contactEmail ? ` · ${conversation.contactEmail}` : ""}
              {conversation.contactPhone ? ` · ${conversation.contactPhone}` : ""}
            </p>
            <p className="mt-0.5 text-xs text-gray-400">
              Создан: {formatDate(conversation.createdAt)}
              {conversation.sourcePage ? ` · Страница: ${conversation.sourcePage}` : ""}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={cn(
                "rounded-full px-2.5 py-1 text-xs font-semibold",
                isClosed ? "bg-gray-100 text-gray-600" : "bg-emerald-50 text-emerald-700",
              )}
            >
              {isClosed ? "Закрыт" : "Открыт"}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void toggleStatus()}
              disabled={statusBusy}
              className="rounded-full"
            >
              {statusBusy ? "…" : isClosed ? "Открыть" : "Закрыть"}
            </Button>
          </div>
        </div>

        {conversation.orderNumber || orderUnavailable ? (
          <div className="mt-3 rounded-lg border border-gray-200 bg-[#FAFAFA] p-3">
            <p className="text-xs font-semibold text-gray-700">Заказ</p>
            {orderUnavailable ? (
              <p className="mt-1 text-xs text-amber-700">Детали заказа временно недоступны</p>
            ) : order ? (
              <div className="mt-1 space-y-1 text-xs text-gray-600">
                <p>
                  №{order.number} · {statusLabel(order.status)} · {formatPrice(order.total)}
                </p>
                {order.items.length > 0 ? (
                  <ul className="list-inside list-disc space-y-0.5">
                    {order.items.map((item, index) => (
                      <li key={`${item.name}-${index}`}>
                        {item.name} × {item.quantity}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : conversation.orderNumber ? (
              <p className="mt-1 text-xs text-gray-600">№{conversation.orderNumber}</p>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto bg-gray-50 px-4 py-4">
        {messages.length === 0 ? (
          <p className="text-sm text-gray-500">Сообщений пока нет.</p>
        ) : (
          messages.map((message) => {
            const outgoing = message.author === "admin";
            return (
              <div key={message.id} className={cn("flex", outgoing ? "justify-end" : "justify-start")}>
                <div
                  className={cn(
                    "max-w-[85%] rounded-2xl px-3 py-2 text-sm shadow-sm",
                    outgoing
                      ? "rounded-br-md bg-[#CC0000] text-white"
                      : "rounded-bl-md bg-white text-gray-900",
                  )}
                >
                  <p className={cn("mb-1 text-[11px] font-medium", outgoing ? "text-white/80" : "text-gray-500")}>
                    {outgoing ? message.adminLabel || "Поддержка" : "Покупатель"}
                  </p>
                  <p className="whitespace-pre-wrap break-words">{message.body}</p>
                  <p className={cn("mt-1 text-[10px]", outgoing ? "text-white/75" : "text-gray-400")}>
                    {formatDate(message.createdAt)}
                  </p>
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="border-t border-gray-100 bg-white p-4">
        <label htmlFor={`support-reply-${conversationId}`} className="text-xs font-medium text-gray-600">
          Ответ покупателю
        </label>
        <Textarea
          id={`support-reply-${conversationId}`}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            if (sendError) setSendError(null);
          }}
          placeholder={isClosed ? "Диалог закрыт" : "Напишите ответ…"}
          className="mt-1.5 min-h-24 max-h-40"
          maxLength={4000}
          disabled={isClosed || sending}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              void send();
            }
          }}
        />
        {sendError ? <p className="mt-2 text-xs text-[#A80000]">{sendError}</p> : null}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-gray-400">Ctrl+Enter — отправить</p>
          <Button
            type="button"
            onClick={() => void send()}
            disabled={sending || isClosed || !draft.trim()}
            className="rounded-full bg-[#CC0000] text-white hover:bg-[#A80000]"
          >
            {sending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Send className="size-4" aria-hidden="true" />}
            {sending ? "Отправка…" : "Отправить"}
          </Button>
        </div>
      </div>
    </div>
  );
}
