"use client";

// Вкладка «Заказы» в админке: список с поиском и фильтром по статусу,
// карточка заказа и смена статуса. Уведомление покупателю в Телеграм
// отправляет API при смене статуса (не UI).

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
  ORDER_STATUSES,
  ORDER_STATUS_LABELS,
  isOrderStatus,
  orderStatusLabel,
  type OrderStatus,
} from "@/lib/order-status";
import { formatPrice } from "../utils";

interface AdminOrderItem {
  id: string;
  name: string;
  price: number;
  quantity: number;
}

interface AdminOrder {
  id: string;
  number: string;
  status: string;
  total: number;
  delivery: string;
  payment: string;
  customerName: string;
  phone: string;
  email: string | null;
  address: string | null;
  comment: string | null;
  createdAt: string;
  items: AdminOrderItem[];
}

const STATUS_CHIP_STYLES: Record<string, string> = {
  new: "bg-[#FCE8E8] text-[#CC0000]",
  paid: "bg-emerald-50 text-emerald-700",
  shipped: "bg-blue-50 text-blue-700",
  ready: "bg-amber-50 text-amber-700",
  cancelled: "bg-gray-100 text-gray-600",
};

const DELIVERY_LABELS: Record<string, string> = {
  pickup: "Самовывоз",
  courier: "Доставка",
};

const PAYMENT_LABELS: Record<string, string> = {
  card: "Картой",
  cash: "При получении",
};

export function OrdersTab({ onChanged }: { onChanged?: () => void }) {
  const { toast } = useToast();
  const [orders, setOrders] = useState<AdminOrder[] | null>(null);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState("");
  // Применённый поиск: меняется по Enter/отправке формы, а не на каждый символ
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | OrderStatus>("all");
  const [selected, setSelected] = useState<AdminOrder | null>(null);
  // Статус в карточке: строка, а не OrderStatus, чтобы показать легаси-значение
  const [draftStatus, setDraftStatus] = useState<string>("new");
  const [saving, setSaving] = useState(false);
  // Номер последнего запроса: медленный старый ответ не перезапишет новый фильтр
  const requestSeq = useRef(0);

  const load = useCallback(() => {
    const seq = ++requestSeq.current;
    setError(false);
    const params = new URLSearchParams();
    if (statusFilter !== "all") params.set("status", statusFilter);
    if (search) params.set("q", search);
    fetch(`/api/admin/orders?${params.toString()}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: { orders: AdminOrder[] }) => {
        if (seq === requestSeq.current) setOrders(data.orders);
      })
      .catch(() => {
        if (seq === requestSeq.current) setError(true);
      });
  }, [statusFilter, search]);

  useEffect(() => {
    load();
  }, [load]);

  const openOrder = (order: AdminOrder) => {
    setSelected(order);
    setDraftStatus(order.status);
  };

  const saveStatus = async () => {
    if (!selected) return;
    setSaving(true);
    try {
      const response = await fetch(`/api/admin/orders/${selected.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: draftStatus }),
      });
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        toast({
          title: "Не удалось сохранить статус",
          description: data?.error,
          variant: "destructive",
        });
        return;
      }
      toast({ title: `Статус: ${orderStatusLabel(draftStatus)}` });
      setSelected(null);
      load();
      onChanged?.();
    } catch {
      toast({
        title: "Сервер недоступен",
        description: "Статус не сохранён — попробуйте ещё раз",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-3">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            setSearch(query.trim());
          }}
          className="relative w-full min-w-0 max-w-sm flex-1"
        >
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-gray-400"
            aria-hidden="true"
          />
          <label htmlFor="admin-orders-search" className="sr-only">
            Поиск заказов
          </label>
          <Input
            id="admin-orders-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Номер, имя или телефон"
            className="h-10 rounded-full border-transparent bg-[#F7F7F7] pl-9 text-sm"
          />
        </form>
        <Select
          value={statusFilter}
          onValueChange={(value) => setStatusFilter(value as "all" | OrderStatus)}
        >
          <SelectTrigger className="h-10 w-52 rounded-full" aria-label="Фильтр по статусу">
            <SelectValue placeholder="Все статусы" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Все статусы</SelectItem>
            {ORDER_STATUSES.map((status) => (
              <SelectItem key={status} value={status}>
                {ORDER_STATUS_LABELS[status]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {error ? (
        <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-gray-500">
          Не удалось загрузить заказы.
          <button
            type="button"
            onClick={load}
            className="font-semibold text-[#CC0000] underline underline-offset-2"
          >
            Повторить
          </button>
        </div>
      ) : orders === null ? (
        <div className="mt-4 flex items-center gap-2 text-sm text-gray-400">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Загружаем…
        </div>
      ) : orders.length === 0 ? (
        <p className="mt-4 text-sm text-gray-500">Заказов нет.</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Номер</TableHead>
                <TableHead>Дата</TableHead>
                <TableHead>Покупатель</TableHead>
                <TableHead>Сумма</TableHead>
                <TableHead>Позиций</TableHead>
                <TableHead>Доставка</TableHead>
                <TableHead>Статус</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {orders.map((order) => (
                <TableRow
                  key={order.id}
                  className="cursor-pointer"
                  onClick={() => openOrder(order)}
                >
                  <TableCell>
                    {/* Кнопка вместо tabIndex на строке: клавиатура и скринридеры */}
                    <button
                      type="button"
                      onClick={() => openOrder(order)}
                      className="font-semibold underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#CC0000]"
                    >
                      {order.number}
                    </button>
                  </TableCell>
                  <TableCell>{new Date(order.createdAt).toLocaleDateString("ru-RU")}</TableCell>
                  <TableCell>
                    <span className="block">{order.customerName}</span>
                    <span className="text-xs text-gray-500">{order.phone}</span>
                  </TableCell>
                  <TableCell className="tabular-nums">{formatPrice(order.total)}</TableCell>
                  <TableCell>{order.items.length}</TableCell>
                  <TableCell>{DELIVERY_LABELS[order.delivery] ?? order.delivery}</TableCell>
                  <TableCell>
                    <span
                      className={`inline-block rounded-sm px-2 py-1 text-xs font-semibold ${
                        STATUS_CHIP_STYLES[order.status] ?? "bg-gray-100 text-gray-600"
                      }`}
                    >
                      {orderStatusLabel(order.status)}
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      >
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          {selected ? (
            <>
              <DialogHeader>
                <DialogTitle>Заказ {selected.number}</DialogTitle>
                <DialogDescription>
                  {new Date(selected.createdAt).toLocaleString("ru-RU")} ·{" "}
                  {DELIVERY_LABELS[selected.delivery] ?? selected.delivery} ·{" "}
                  {PAYMENT_LABELS[selected.payment] ?? selected.payment}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3 text-sm">
                <p>
                  <span className="font-semibold">{selected.customerName}</span> ·{" "}
                  {selected.phone}
                  {selected.email ? ` · ${selected.email}` : ""}
                </p>
                {selected.address ? (
                  <p className="text-gray-600">Адрес: {selected.address}</p>
                ) : null}
                {selected.comment ? (
                  <p className="text-gray-600">Комментарий: {selected.comment}</p>
                ) : null}
                <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
                  {selected.items.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-3 px-3 py-2"
                    >
                      <span className="min-w-0">
                        <span className="block truncate">{item.name}</span>
                        <span className="text-xs text-gray-500">
                          {formatPrice(item.price)} × {item.quantity}
                        </span>
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums">
                        {formatPrice(item.price * item.quantity)}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="text-right text-base font-extrabold tabular-nums">
                  Итого: {formatPrice(selected.total)}
                </p>
                <div className="flex flex-wrap items-center gap-3 border-t border-gray-100 pt-3">
                  <Select value={draftStatus} onValueChange={setDraftStatus}>
                    <SelectTrigger
                      className="h-10 w-52 rounded-full"
                      aria-label="Новый статус заказа"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {!isOrderStatus(selected.status) ? (
                        <SelectItem value={selected.status} disabled>
                          {selected.status} (устаревший)
                        </SelectItem>
                      ) : null}
                      {ORDER_STATUSES.map((status) => (
                        <SelectItem key={status} value={status}>
                          {ORDER_STATUS_LABELS[status]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    type="button"
                    disabled={
                      saving || !isOrderStatus(draftStatus) || draftStatus === selected.status
                    }
                    onClick={() => void saveStatus()}
                    className="rounded-full bg-[#CC0000] text-white hover:bg-[#A80000]"
                  >
                    {saving ? (
                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    ) : null}
                    Сохранить статус
                  </Button>
                </div>
                <p className="text-xs text-gray-500">
                  При смене статуса покупатель получит уведомление в Телеграм, если он
                  подключён.
                </p>
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
