"use client";

// Справочник складов: список, добавление и редактирование в модальном окне,
// удаление — с подтверждением (только склады без остатков).

import { useCallback, useEffect, useState } from "react";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import type { WarehouseView } from "@/lib/admin-types";
import {
  SUPPLIER_STATUS_CLASSES,
  WAREHOUSE_KIND_LABELS,
  WAREHOUSE_STATUS_LABELS,
} from "@/lib/purchase-ui";
import {
  CARD_CLASS,
  ERROR_BANNER_CLASS,
  OUTLINE_PILL_BUTTON_CLASS,
  RED_PILL_BUTTON_CLASS,
  SELECT_CLASS,
} from "@/lib/ui";
import { cn } from "@/lib/utils";
import { Loader2, Pencil, Plus, Trash2, Warehouse as WarehouseIcon } from "lucide-react";

const EMPTY_FORM = {
  name: "",
  kind: "store",
  country: "",
  address: "",
  status: "active",
};

export function WarehousesView() {
  const [warehouses, setWarehouses] = useState<WarehouseView[] | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ id: string | null } | null>(null);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<WarehouseView | null>(null);

  const load = useCallback(async () => {
    setPageError(null);
    try {
      const response = await fetch("/api/admin/warehouses", { cache: "no-store" });
      if (!response.ok) throw new Error("load");
      const data = (await response.json()) as { warehouses: WarehouseView[] };
      setWarehouses(data.warehouses);
    } catch {
      setPageError("Не удалось загрузить склады");
      setWarehouses([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const openCreate = () => {
    setForm({ ...EMPTY_FORM });
    setFormError(null);
    setDialog({ id: null });
  };

  const openEdit = (warehouse: WarehouseView) => {
    setForm({
      name: warehouse.name,
      kind: warehouse.kind,
      country: warehouse.country,
      address: warehouse.address,
      status: warehouse.status,
    });
    setFormError(null);
    setDialog({ id: warehouse.id });
  };

  const closeDialog = () => {
    setDialog(null);
    setFormError(null);
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!dialog) return;
    setFormError(null);
    setSaving(true);
    const response = await fetch(
      dialog.id ? `/api/admin/warehouses/${dialog.id}` : "/api/admin/warehouses",
      {
        method: dialog.id ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          kind: form.kind,
          country: form.country.trim(),
          address: form.address.trim(),
          status: form.status,
        }),
      },
    ).catch(() => null);
    setSaving(false);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setFormError(data?.error ?? "Не удалось сохранить склад");
      return;
    }
    closeDialog();
    await load();
  };

  const confirmDelete = async () => {
    const warehouse = deleting;
    if (!warehouse) return;
    setDeleting(null);
    setPageError(null);
    const response = await fetch(`/api/admin/warehouses/${warehouse.id}`, {
      method: "DELETE",
    }).catch(() => null);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setPageError(data?.error ?? "Не удалось удалить склад");
      return;
    }
    await load();
  };

  return (
    <AdminShell active="warehouses">
      <AdminPageHeader
        title="Склады"
        description="Склады магазина и форвардеров — куда приходит товар из закупок"
      />

      {pageError ? (
        <div role="alert" className={`mb-4 ${ERROR_BANNER_CLASS}`}>
          {pageError}
        </div>
      ) : null}

      <div className={CARD_CLASS}>
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-gray-900">Список складов</h2>
            <p className="mt-0.5 text-xs text-gray-500">
              Остатки и приёмка заказов привязываются к выбранному складу
            </p>
          </div>
          <Button
            type="button"
            onClick={openCreate}
            className={`ml-auto h-10 px-4 ${RED_PILL_BUTTON_CLASS}`}
          >
            <Plus className="size-4" aria-hidden="true" />
            Добавить склад
          </Button>
        </div>

        <div className="mt-4">
          {warehouses === null ? (
            <div className="space-y-2.5">
              {Array.from({ length: 4 }, (_, index) => (
                <Skeleton key={index} className="h-14 w-full rounded-lg" />
              ))}
            </div>
          ) : warehouses.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-gray-300 py-12 text-center">
              <WarehouseIcon className="size-10 text-gray-300" aria-hidden="true" />
              <p className="text-sm font-bold text-gray-900">Складов пока нет</p>
              <p className="max-w-xs text-xs text-gray-500">
                Добавьте «Склад Магазина» и склад форвардера — для остатков и приёмки
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-gray-100 hover:bg-transparent">
                    <TableHead>Название</TableHead>
                    <TableHead>Тип</TableHead>
                    <TableHead>Страна</TableHead>
                    <TableHead>Адрес</TableHead>
                    <TableHead>Статус</TableHead>
                    <TableHead>Позиций остатка</TableHead>
                    <TableHead className="w-[88px]" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {warehouses.map((warehouse) => (
                    <TableRow key={warehouse.id} className="border-gray-100">
                      <TableCell className="text-sm font-semibold text-gray-900">
                        {warehouse.name}
                      </TableCell>
                      <TableCell className="text-sm text-gray-700">
                        {WAREHOUSE_KIND_LABELS[warehouse.kind] ?? warehouse.kind}
                      </TableCell>
                      <TableCell className="text-sm text-gray-700">
                        {warehouse.country || "—"}
                      </TableCell>
                      <TableCell className="max-w-[320px] text-sm text-gray-700">
                        {warehouse.address || "—"}
                      </TableCell>
                      <TableCell>
                        <span
                          className={cn(
                            "inline-flex rounded-full px-2.5 py-1 text-xs font-semibold leading-none",
                            SUPPLIER_STATUS_CLASSES[warehouse.status] ??
                              "bg-gray-100 text-gray-600",
                          )}
                        >
                          {WAREHOUSE_STATUS_LABELS[warehouse.status] ?? warehouse.status}
                        </span>
                      </TableCell>
                      <TableCell>
                        <span
                          className={cn(
                            "inline-flex rounded-full px-2.5 py-1 text-xs font-semibold leading-none",
                            warehouse._count.stock === 0
                              ? "bg-gray-100 text-gray-400"
                              : "bg-[#FCE8E8] text-[#CC0000]",
                          )}
                        >
                          {warehouse._count.stock}
                        </span>
                      </TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => openEdit(warehouse)}
                            aria-label={`Редактировать склад: ${warehouse.name}`}
                            title="Редактировать"
                            className="size-9 rounded-full text-gray-600 hover:bg-gray-100 hover:text-gray-900"
                          >
                            <Pencil className="size-4" aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => setDeleting(warehouse)}
                            aria-label={`Удалить склад: ${warehouse.name}`}
                            title="Удалить"
                            className="size-9 rounded-full text-[#CC0000] hover:bg-[#FCE8E8] hover:text-[#A80000]"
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
      </div>

      <Dialog open={dialog !== null} onOpenChange={(open) => (!open ? closeDialog() : null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{dialog?.id ? "Редактирование склада" : "Новый склад"}</DialogTitle>
            <DialogDescription>
              Склад используется в остатках, приёмке заказов и отправках
            </DialogDescription>
          </DialogHeader>
          <form id="warehouse-form" onSubmit={(event) => void save(event)} className="grid gap-4">
            <div>
              <Label htmlFor="warehouse-name">Название *</Label>
              <Input
                id="warehouse-name"
                value={form.name}
                onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                placeholder="Склад Магазина"
                className="mt-1.5"
                required
                autoFocus
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="warehouse-kind">Тип</Label>
                <select
                  id="warehouse-kind"
                  value={form.kind}
                  onChange={(event) => setForm((current) => ({ ...current, kind: event.target.value }))}
                  className={`mt-1.5 ${SELECT_CLASS}`}
                >
                  <option value="store">{WAREHOUSE_KIND_LABELS.store}</option>
                  <option value="forwarder">{WAREHOUSE_KIND_LABELS.forwarder}</option>
                </select>
              </div>
              <div>
                <Label htmlFor="warehouse-status">Статус</Label>
                <select
                  id="warehouse-status"
                  value={form.status}
                  onChange={(event) => setForm((current) => ({ ...current, status: event.target.value }))}
                  className={`mt-1.5 ${SELECT_CLASS}`}
                >
                  <option value="active">{WAREHOUSE_STATUS_LABELS.active}</option>
                  <option value="inactive">{WAREHOUSE_STATUS_LABELS.inactive}</option>
                </select>
              </div>
            </div>
            <div>
              <Label htmlFor="warehouse-country">Страна</Label>
              <Input
                id="warehouse-country"
                value={form.country}
                onChange={(event) => setForm((current) => ({ ...current, country: event.target.value }))}
                placeholder="RU"
                className="mt-1.5"
              />
            </div>
            <div>
              <Label htmlFor="warehouse-address">Адрес</Label>
              <Input
                id="warehouse-address"
                value={form.address}
                onChange={(event) => setForm((current) => ({ ...current, address: event.target.value }))}
                placeholder="Полный адрес склада"
                className="mt-1.5"
              />
            </div>
            {formError ? (
              <p role="alert" className="text-sm text-[#CC0000]">
                {formError}
              </p>
            ) : null}
          </form>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={closeDialog}
              className={`rounded-full ${OUTLINE_PILL_BUTTON_CLASS}`}
            >
              Отмена
            </Button>
            <Button
              type="submit"
              form="warehouse-form"
              disabled={saving}
              className={`rounded-full ${RED_PILL_BUTTON_CLASS}`}
            >
              {saving && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
              {dialog?.id ? "Сохранить" : "Добавить"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleting !== null} onOpenChange={(open) => (!open ? setDeleting(null) : null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить склад «{deleting?.name}»?</AlertDialogTitle>
            <AlertDialogDescription>
              Склад исчезнет из выбора при приёмке и создании заказов. Склад с остатками
              удалить нельзя. Действие необратимо.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">Отмена</AlertDialogCancel>
            <AlertDialogAction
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
