"use client";

// Админка закупок: вход по паролю (cookie km_admin, как в админке сайта)
// и список заказов поставщику с фильтрами по статусу и поставщику.

import { useCallback, useEffect, useState } from "react";
import { LockKeyhole, Pencil, Plus, Trash2 } from "lucide-react";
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
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { AdminPageHeader, AdminShell } from "@/components/admin-shell";
import { OrdersSectionTabs } from "@/components/orders-section-tabs";
import { formatDate, formatUSD, useAdminTheme } from "@/lib/admin-theme";
import type { PurchaseOrderView, SupplierView } from "@/lib/admin-types";
import {
  ORDER_STATUSES,
  ORDER_STATUS_CLASSES,
  ORDER_STATUS_LABELS,
} from "@/lib/purchase-ui";
import { FILTER_SELECT_CLASS, RED_PILL_BUTTON_CLASS } from "@/lib/ui";
import { cn } from "@/lib/utils";

export default function PurchasingAdminPage() {
  const { dark } = useAdminTheme();
  const [admin, setAdmin] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);
  const [orders, setOrders] = useState<PurchaseOrderView[] | null>(null);
  const [suppliers, setSuppliers] = useState<SupplierView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState("all");
  const [supplierFilter, setSupplierFilter] = useState("all");
  const [deleting, setDeleting] = useState<PurchaseOrderView | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const loadOrders = useCallback(() => {
    setError(null);
    const params = new URLSearchParams();
    if (statusFilter !== "all") params.set("status", statusFilter);
    if (supplierFilter !== "all") params.set("supplierId", supplierFilter);
    fetch(`/api/admin/orders?${params.toString()}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("load"))))
      .then((data: { orders: PurchaseOrderView[] }) => setOrders(data.orders))
      .catch(() => {
        setError("Не удалось загрузить заказы");
        setOrders([]);
      });
  }, [statusFilter, supplierFilter]);

  useEffect(() => {
    fetch("/api/admin/session", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("session"))))
      .then((data: { admin: boolean }) => setAdmin(data.admin))
      .catch(() => setAdmin(false));
  }, []);

  useEffect(() => {
    if (!admin) return;
    loadOrders();
  }, [admin, loadOrders]);

  useEffect(() => {
    if (!admin) return;
    fetch("/api/admin/suppliers", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("suppliers"))))
      .then((data: { suppliers: SupplierView[] }) => setSuppliers(data.suppliers))
      .catch(() => {});
  }, [admin]);

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeleteBusy(true);
    setError(null);
    const response = await fetch(`/api/admin/orders/${deleting.id}`, {
      method: "DELETE",
    }).catch(() => null);
    setDeleteBusy(false);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error ?? "Не удалось удалить заказ");
      setDeleting(null);
      return;
    }
    setDeleting(null);
    loadOrders();
  };

  const login = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoginError(null);
    const response = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    }).catch(() => null);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setLoginError(data?.error ?? "Не удалось войти");
      return;
    }
    setPassword("");
    setAdmin(true);
  };

  if (admin === null) {
    return (
      <div className={cn("flex min-h-screen items-center justify-center bg-[#F7F7F7]", dark && "dark")}>
        <p className="text-sm text-gray-500">Проверка доступа…</p>
      </div>
    );
  }

  if (!admin) {
    return (
      <div
        className={cn(
          "flex min-h-screen items-center justify-center bg-[#F7F7F7] px-4 py-10",
          dark && "dark",
        )}
        suppressHydrationWarning
      >
        <form
          onSubmit={(event) => void login(event)}
          className="w-full max-w-sm rounded-2xl border border-gray-200 bg-white p-6 shadow-sm dark:border-white/10 dark:bg-[#18181b]"
        >
          <div className="flex size-11 items-center justify-center rounded-full bg-[#EBEBEB] dark:bg-white/10">
            <LockKeyhole className="size-5 text-gray-700 dark:text-gray-200" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-xl font-bold tracking-tight text-gray-900">
            Вход в админку закупок
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            Введите пароль администратора, чтобы управлять закупками и остатками.
          </p>

          <label
            htmlFor="admin-password"
            className="mt-5 block text-sm font-semibold text-gray-900"
          >
            Пароль
          </label>
          <Input
            id="admin-password"
            type="password"
            autoComplete="current-password"
            autoFocus
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="mt-1.5 rounded-full border-gray-300"
            aria-invalid={loginError !== null}
          />
          {loginError ? (
            <p role="alert" className="mt-2 text-sm text-[#CC0000]">
              {loginError}
            </p>
          ) : null}

          <Button
            type="submit"
            disabled={password.length === 0}
            className="mt-4 w-full rounded-full bg-[#CC0000] text-white hover:bg-[#AA0000]"
          >
            Войти
          </Button>
        </form>
      </div>
    );
  }

  return (
    <AdminShell active="orders">
      <AdminPageHeader
        title="Заказы поставщику"
        description="Закупки, оплаты поставщикам и приёмка товара на склады"
        actions={
          <Button
            asChild
            className="h-10 rounded-full bg-[#CC0000] px-4 text-white hover:bg-[#A80000]"
          >
            <a href="/orders/new">
              <Plus className="size-4" aria-hidden="true" />
              Новый заказ
            </a>
          </Button>
        }
      />

      <OrdersSectionTabs active="supplier" />

      {error ? (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-[#F5C2C2] bg-[#FCE8E8] px-4 py-3 text-sm text-[#A80000] dark:border-white/15"
        >
          {error}
        </div>
      ) : null}

      <div className="rounded-xl border border-gray-200 bg-white p-4 dark:border-white/10">
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            aria-label="Фильтр по статусу"
            className={FILTER_SELECT_CLASS}
          >
            <option value="all">Все статусы</option>
            {ORDER_STATUSES.map((status) => (
              <option key={status} value={status}>
                {ORDER_STATUS_LABELS[status] ?? status}
              </option>
            ))}
          </select>
          <select
            value={supplierFilter}
            onChange={(event) => setSupplierFilter(event.target.value)}
            aria-label="Фильтр по поставщику"
            className={FILTER_SELECT_CLASS}
          >
            <option value="all">Все поставщики</option>
            {suppliers.map((supplier) => (
              <option key={supplier.id} value={supplier.id}>
                {supplier.name}
              </option>
            ))}
          </select>
          <Button
            type="button"
            variant="outline"
            onClick={() => loadOrders()}
            className="h-10 rounded-full border-gray-300 px-4"
          >
            Обновить
          </Button>
          {orders ? (
            <span className="ml-auto text-xs text-gray-400">Заказов: {orders.length}</span>
          ) : null}
        </div>
      </div>

      <div className="mt-4 overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-white/10">
        {orders === null ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 5 }, (_, index) => (
              <Skeleton key={index} className="h-14 w-full rounded-lg" />
            ))}
          </div>
        ) : orders.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
            <p className="text-sm font-bold text-gray-900">Заказов пока нет</p>
            <p className="max-w-xs text-xs text-gray-500">
              Создайте первый заказ поставщику — он появится в списке и в истории
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-gray-100 hover:bg-transparent">
                  <TableHead>Номер</TableHead>
                  <TableHead>Дата</TableHead>
                  <TableHead>Поставщик</TableHead>
                  <TableHead>Позиции</TableHead>
                  <TableHead>Сумма</TableHead>
                  <TableHead>Оплачено</TableHead>
                  <TableHead>Статус</TableHead>
                  <TableHead className="w-[100px] text-right">Действия</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {orders.map((order) => (
                  <TableRow key={order.id} className="border-gray-100">
                    <TableCell>
                      <a
                        href={`/orders/${order.id}`}
                        className="text-sm font-bold text-[#CC0000] underline decoration-gray-300 underline-offset-4 hover:decoration-[#CC0000]"
                      >
                        {order.number}
                      </a>
                    </TableCell>
                    <TableCell className="text-sm text-gray-700">
                      {formatDate(order.createdAt)}
                      {order.orderNumber ? (
                        <span className="mt-0.5 block text-xs text-gray-400">
                          заказ сайта {order.orderNumber}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-sm text-gray-700">{order.supplier.name}</TableCell>
                    <TableCell className="min-w-[220px]">
                      <div className="grid gap-1">
                        {order.items.map((item) => (
                          <p key={item.id} className="text-xs text-gray-700">
                            {item.quantity}× {item.name}
                            <span className="text-gray-400"> · {formatUSD(item.unitUSD)}/шт</span>
                          </p>
                        ))}
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm font-semibold text-gray-900">
                      {formatUSD(order.totalUSD)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-gray-700">
                      {order.paidUSD > 0 ? formatUSD(order.paidUSD) : "—"}
                      {order.paidUSD > 0 ? (
                        <span
                          className={cn(
                            "mt-0.5 block text-xs",
                            order.paidUSD >= order.totalUSD
                              ? "text-emerald-700"
                              : "text-amber-700",
                          )}
                        >
                          {order.paidUSD >= order.totalUSD ? "оплачено" : "частично"}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <span
                        className={cn(
                          "inline-flex rounded-full px-2.5 py-1 text-xs font-semibold leading-none",
                          ORDER_STATUS_CLASSES[order.status] ?? "bg-gray-100 text-gray-600",
                        )}
                      >
                        {ORDER_STATUS_LABELS[order.status] ?? order.status}
                      </span>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          asChild
                          variant="ghost"
                          size="icon"
                          className="size-9 rounded-full text-gray-600 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-300 dark:hover:bg-white/10 dark:hover:text-gray-100"
                        >
                          <a
                            href={`/orders/${order.id}/edit`}
                            aria-label={`Редактировать заказ: ${order.number}`}
                            title="Редактировать"
                          >
                            <Pencil className="size-4" aria-hidden="true" />
                          </a>
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => setDeleting(order)}
                          aria-label={`Удалить заказ: ${order.number}`}
                          title="Удалить"
                          className="size-9 rounded-full text-[#CC0000] hover:bg-[#FCE8E8] hover:text-[#A80000] dark:text-[#ff6b6b] dark:hover:bg-[#CC0000]/15"
                        >
                          <Trash2 className="size-4" aria-hidden="true" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => (!open ? setDeleting(null) : null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить заказ {deleting?.number}?</AlertDialogTitle>
            <AlertDialogDescription>
              Заказ и его позиции будут удалены без возможности восстановления. Заказ с
              платежами, приёмкой или отправками удалить нельзя.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">Отмена</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteBusy}
              onClick={() => void confirmDelete()}
              className={`rounded-full ${RED_PILL_BUTTON_CLASS}`}
            >
              Удалить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AdminShell>
  );
}
