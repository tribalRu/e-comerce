"use client";

// Остатки на складах: таблица остатков, журнал транзакций, форма настройки
// и форма перемещения между складами.

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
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
import { formatDateTime } from "@/lib/admin-theme";
import type {
  StockTransactionView,
  StockView,
  WarehouseView,
} from "@/lib/admin-types";
import { STOCK_KIND_LABELS } from "@/lib/purchase-ui";
import {
  CARD_CLASS,
  ERROR_BANNER_CLASS,
  RED_PILL_BUTTON_CLASS,
  SELECT_CLASS,
  SUCCESS_BANNER_CLASS,
} from "@/lib/ui";
import { cn } from "@/lib/utils";

export function StockViewPage() {
  const [warehouses, setWarehouses] = useState<WarehouseView[]>([]);
  const [stocks, setStocks] = useState<StockView[] | null>(null);
  const [transactions, setTransactions] = useState<StockTransactionView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [productId, setProductId] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [reserved, setReserved] = useState("");
  const [note, setNote] = useState("");

  const [transferProductId, setTransferProductId] = useState("");
  const [fromWarehouseId, setFromWarehouseId] = useState("");
  const [toWarehouseId, setToWarehouseId] = useState("");
  const [transferQuantity, setTransferQuantity] = useState("");
  const [transferNote, setTransferNote] = useState("");

  const load = useCallback(() => {
    setError(null);
    Promise.all([
      fetch("/api/admin/warehouses", { cache: "no-store" }).then((res) =>
        res.ok ? res.json() : Promise.reject(new Error("warehouses")),
      ),
      fetch("/api/admin/stock", { cache: "no-store" }).then((res) =>
        res.ok ? res.json() : Promise.reject(new Error("stock")),
      ),
      fetch("/api/admin/stock?transactions=1&limit=50", { cache: "no-store" }).then((res) =>
        res.ok ? res.json() : Promise.reject(new Error("transactions")),
      ),
    ])
      .then(
        ([warehouseData, stockData, transactionData]: [
          { warehouses: WarehouseView[] },
          { stocks: StockView[] },
          { transactions: StockTransactionView[] },
        ]) => {
          setWarehouses(warehouseData.warehouses);
          setStocks(stockData.stocks);
          setTransactions(transactionData.transactions);
          setWarehouseId((value) => value || warehouseData.warehouses[0]?.id || "");
          setFromWarehouseId((value) => value || warehouseData.warehouses[0]?.id || "");
          setToWarehouseId(
            (value) =>
              value ||
              warehouseData.warehouses[1]?.id ||
              warehouseData.warehouses[0]?.id ||
              "",
          );
        },
      )
      .catch(() => {
        setError("Не удалось загрузить остатки");
        setStocks([]);
      });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const saveStock = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    const response = await fetch("/api/admin/stock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        productId: Number(productId),
        warehouseId,
        quantity: Number(quantity),
        ...(reserved !== "" ? { reserved: Number(reserved) } : {}),
        note: note.trim(),
      }),
    }).catch(() => null);
    setSaving(false);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error ?? "Не удалось сохранить остаток");
      return;
    }
    setNotice(`Остаток товара #${productId} сохранён`);
    setProductId("");
    setQuantity("");
    setReserved("");
    setNote("");
    load();
  };

  const saveTransfer = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    const response = await fetch("/api/admin/stock/transfer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        productId: Number(transferProductId),
        fromWarehouseId,
        toWarehouseId,
        quantity: Number(transferQuantity),
        note: transferNote.trim(),
      }),
    }).catch(() => null);
    setSaving(false);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error ?? "Не удалось переместить остаток");
      return;
    }
    setNotice("Остаток перемещён");
    setTransferProductId("");
    setTransferQuantity("");
    setTransferNote("");
    load();
  };

  const warehouseName = (id: string) =>
    warehouses.find((warehouse) => warehouse.id === id)?.name ?? id.slice(0, 8);

  return (
    <AdminShell active="stock">
      <AdminPageHeader
        title="Остатки"
        description="Количества товаров на складах и журнал изменений"
      />

      {error ? (
        <div role="alert" className={`mb-4 ${ERROR_BANNER_CLASS}`}>
          {error}
        </div>
      ) : null}
      {notice ? (
        <div role="status" className={`mb-4 ${SUCCESS_BANNER_CLASS}`}>
          {notice}
        </div>
      ) : null}

      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <form onSubmit={(event) => void saveStock(event)} className={`${CARD_CLASS} grid gap-3`}>
          <div>
            <h2 className="text-base font-bold text-gray-900">Настроить остаток</h2>
            <p className="mt-0.5 text-xs text-gray-500">
              Первая настройка добавляет товар в учёт — сайт начнёт проверять его наличие
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="stock-product">ID товара сайта *</Label>
              <Input
                id="stock-product"
                value={productId}
                onChange={(event) => setProductId(event.target.value)}
                inputMode="numeric"
                placeholder="15"
                className="mt-1.5"
                required
              />
            </div>
            <div>
              <Label htmlFor="stock-warehouse">Склад *</Label>
              <select
                id="stock-warehouse"
                value={warehouseId}
                onChange={(event) => setWarehouseId(event.target.value)}
                className={`mt-1.5 ${SELECT_CLASS}`}
                required
              >
                <option value="" disabled>
                  Выберите склад
                </option>
                {warehouses.map((warehouse) => (
                  <option key={warehouse.id} value={warehouse.id}>
                      {warehouse.name}{warehouse.country ? ` (${warehouse.country})` : ""}
                    </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="stock-quantity">Количество *</Label>
              <Input
                id="stock-quantity"
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
                inputMode="numeric"
                className="mt-1.5"
                required
              />
            </div>
            <div>
              <Label htmlFor="stock-reserved">Резерв</Label>
              <Input
                id="stock-reserved"
                value={reserved}
                onChange={(event) => setReserved(event.target.value)}
                inputMode="numeric"
                placeholder="0"
                className="mt-1.5"
              />
            </div>
          </div>
          <div>
            <Label htmlFor="stock-note">Причина правки</Label>
            <Input
              id="stock-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              className="mt-1.5"
            />
          </div>
          <div>
            <Button
              type="submit"
              disabled={saving}
              className={`h-9 px-4 ${RED_PILL_BUTTON_CLASS}`}
            >
              Сохранить остаток
            </Button>
          </div>
        </form>

        <form
          onSubmit={(event) => void saveTransfer(event)}
          className={`${CARD_CLASS} grid gap-3`}
        >
          <div>
            <h2 className="text-base font-bold text-gray-900">Перемещение между складами</h2>
            <p className="mt-0.5 text-xs text-gray-500">
              Списание с одного склада и приход на другой с записью в журнал
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="transfer-product">ID товара сайта *</Label>
              <Input
                id="transfer-product"
                value={transferProductId}
                onChange={(event) => setTransferProductId(event.target.value)}
                inputMode="numeric"
                className="mt-1.5"
                required
              />
            </div>
            <div>
              <Label htmlFor="transfer-qty">Количество *</Label>
              <Input
                id="transfer-qty"
                value={transferQuantity}
                onChange={(event) => setTransferQuantity(event.target.value)}
                inputMode="numeric"
                className="mt-1.5"
                required
              />
            </div>
            <div>
              <Label htmlFor="transfer-from">Со склада *</Label>
              <select
                id="transfer-from"
                value={fromWarehouseId}
                onChange={(event) => setFromWarehouseId(event.target.value)}
                className={`mt-1.5 ${SELECT_CLASS}`}
                required
              >
                {warehouses.map((warehouse) => (
                  <option key={warehouse.id} value={warehouse.id}>
                      {warehouse.name}{warehouse.country ? ` (${warehouse.country})` : ""}
                    </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="transfer-to">На склад *</Label>
              <select
                id="transfer-to"
                value={toWarehouseId}
                onChange={(event) => setToWarehouseId(event.target.value)}
                className={`mt-1.5 ${SELECT_CLASS}`}
                required
              >
                {warehouses.map((warehouse) => (
                  <option key={warehouse.id} value={warehouse.id}>
                      {warehouse.name}{warehouse.country ? ` (${warehouse.country})` : ""}
                    </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <Label htmlFor="transfer-note">Комментарий</Label>
            <Input
              id="transfer-note"
              value={transferNote}
              onChange={(event) => setTransferNote(event.target.value)}
              className="mt-1.5"
            />
          </div>
          <div>
            <Button
              type="submit"
              variant="outline"
              disabled={saving}
              className="h-9 rounded-full border-gray-300 px-4"
            >
              Переместить
            </Button>
          </div>
        </form>
      </div>

      <section className={`${CARD_CLASS} mb-4`}>
        <h2 className="mb-4 text-base font-bold text-gray-900">Остатки по складам</h2>
        {stocks === null ? (
          <div className="space-y-2.5">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} className="h-12 w-full rounded-lg" />
            ))}
          </div>
        ) : stocks.length === 0 ? (
          <p className="text-sm text-gray-500">
            Остатков пока нет — настройте первый товар в форме выше.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-gray-100 hover:bg-transparent">
                  <TableHead>Товар</TableHead>
                  <TableHead>Склад</TableHead>
                  <TableHead>Количество</TableHead>
                  <TableHead>Резерв</TableHead>
                  <TableHead>Доступно</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {stocks.map((stock) => (
                  <TableRow key={stock.id} className="border-gray-100">
                    <TableCell className="text-sm font-semibold text-gray-900">
                      #{stock.productId}
                    </TableCell>
                    <TableCell className="text-sm text-gray-700">{stock.warehouse.name}</TableCell>
                    <TableCell className="text-sm text-gray-700">{stock.quantity}</TableCell>
                    <TableCell className="text-sm text-gray-700">{stock.reserved}</TableCell>
                    <TableCell>
                      <span
                        className={cn(
                          "inline-flex rounded-full px-2.5 py-1 text-xs font-semibold leading-none",
                          stock.available === 0
                            ? "bg-gray-100 text-gray-400"
                            : "bg-emerald-50 text-emerald-700",
                        )}
                      >
                        {stock.available}
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      <section className={CARD_CLASS}>
        <h2 className="mb-4 text-base font-bold text-gray-900">Журнал изменений</h2>
        {transactions.length === 0 ? (
          <p className="text-sm text-gray-500">Записей нет.</p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-gray-100 hover:bg-transparent">
                  <TableHead>Дата</TableHead>
                  <TableHead>Товар</TableHead>
                  <TableHead>Склад</TableHead>
                  <TableHead>Изменение</TableHead>
                  <TableHead>Операция</TableHead>
                  <TableHead>Комментарий</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {transactions.map((transaction) => (
                  <TableRow key={transaction.id} className="border-gray-100">
                    <TableCell className="whitespace-nowrap text-xs text-gray-500">
                      {formatDateTime(transaction.createdAt)}
                    </TableCell>
                    <TableCell className="text-sm text-gray-700">
                      #{transaction.productId}
                    </TableCell>
                    <TableCell className="text-sm text-gray-700">
                      {warehouseName(transaction.warehouseId)}
                    </TableCell>
                    <TableCell
                      className={cn(
                        "text-sm font-semibold",
                        transaction.delta > 0 ? "text-emerald-700" : "text-[#CC0000]",
                      )}
                    >
                      {transaction.delta > 0 ? `+${transaction.delta}` : transaction.delta}
                    </TableCell>
                    <TableCell className="text-sm text-gray-700">
                      {STOCK_KIND_LABELS[transaction.kind] ?? transaction.kind}
                    </TableCell>
                    <TableCell className="text-sm text-gray-500">
                      {transaction.note || "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>
    </AdminShell>
  );
}
