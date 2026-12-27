"use client";

// Платёжные инструменты (карты, PayPal, криптокошельки) и журнал курсов валют.
// Для Freedom Finance показывается сумма пополнения: первое пополнение месяца
// до 25 000 ₽ получает курс без надбавки, последующие — +1%.

import { useCallback, useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { AdminHeader } from "@/components/admin-header";
import { adminStyles, formatDate, useAdminTheme } from "@/lib/admin-theme";
import type { ExchangeRateView, PaymentAccountView } from "@/lib/admin-types";
import {
  EXCHANGE_RATE_SOURCES,
  EXCHANGE_RATE_SOURCE_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHODS,
} from "@/lib/purchase-ui";

function formatRate(value: number): string {
  return new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 4 }).format(value);
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export function PaymentsView() {
  const { dark, p, toggleTheme } = useAdminTheme();
  const [accounts, setAccounts] = useState<PaymentAccountView[] | null>(null);
  const [rates, setRates] = useState<ExchangeRateView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);
  const [accountName, setAccountName] = useState("");
  const [accountKind, setAccountKind] = useState("card");
  const [accountId, setAccountId] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [isEnabled, setIsEnabled] = useState(true);
  const [accountComment, setAccountComment] = useState("");

  const [source, setSource] = useState("manual");
  const [rate, setRate] = useState("");
  const [date, setDate] = useState(today());
  const [amountRUB, setAmountRUB] = useState("");
  const [rateComment, setRateComment] = useState("");

  const load = useCallback(() => {
    setError(null);
    Promise.all([
      fetch("/api/admin/payment-accounts", { cache: "no-store" }).then((res) =>
        res.ok ? res.json() : Promise.reject(new Error("accounts")),
      ),
      fetch("/api/admin/exchange-rates", { cache: "no-store" }).then((res) =>
        res.ok ? res.json() : Promise.reject(new Error("rates")),
      ),
    ])
      .then(([accountData, rateData]: [
        { accounts: PaymentAccountView[] },
        { exchangeRates: ExchangeRateView[] },
      ]) => {
        setAccounts(accountData.accounts);
        setRates(rateData.exchangeRates);
      })
      .catch(() => {
        setError("Не удалось загрузить платежи и курсы");
        setAccounts([]);
        setRates([]);
      });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const resetAccountForm = () => {
    setEditingAccountId(null);
    setAccountName("");
    setAccountKind("card");
    setAccountId("");
    setCurrency("USD");
    setIsEnabled(true);
    setAccountComment("");
  };

  const startEditAccount = (account: PaymentAccountView) => {
    setEditingAccountId(account.id);
    setAccountName(account.name);
    setAccountKind(account.kind);
    setAccountId(account.accountId);
    setCurrency(account.currency);
    setIsEnabled(account.isEnabled);
    setAccountComment(account.comment);
  };

  const saveAccount = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    const response = await fetch(
      editingAccountId
        ? `/api/admin/payment-accounts/${editingAccountId}`
        : "/api/admin/payment-accounts",
      {
        method: editingAccountId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: accountName.trim(),
          kind: accountKind,
          accountId: accountId.trim(),
          currency: currency.trim().toUpperCase(),
          isEnabled,
          comment: accountComment.trim(),
        }),
      },
    ).catch(() => null);
    setSaving(false);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error ?? "Не удалось сохранить инструмент");
      return;
    }
    setNotice("Платёжный инструмент сохранён");
    resetAccountForm();
    load();
  };

  const removeAccount = async (account: PaymentAccountView) => {
    if (!window.confirm(`Удалить инструмент «${account.name}»?`)) return;
    const response = await fetch(`/api/admin/payment-accounts/${account.id}`, {
      method: "DELETE",
    }).catch(() => null);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error ?? "Не удалось удалить инструмент");
      return;
    }
    if (editingAccountId === account.id) resetAccountForm();
    load();
  };

  const saveRate = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    const response = await fetch("/api/admin/exchange-rates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source,
        rate: Number(rate),
        date,
        ...(source === "freedom" && amountRUB !== "" ? { amountRUB: Number(amountRUB) } : {}),
        comment: rateComment.trim(),
      }),
    }).catch(() => null);
    setSaving(false);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error ?? "Не удалось сохранить курс");
      return;
    }
    setNotice("Курс зафиксирован");
    setRate("");
    setAmountRUB("");
    setRateComment("");
    load();
  };

  const { page, card, input, button, secondary } = adminStyles(p);
  const field = { display: "grid", gap: 4, fontSize: 13 } as CSSProperties;
  const labelStyle = { color: p.muted, fontWeight: 600 } as CSSProperties;

  return (
    <main style={page}>
      <AdminHeader title="Платежи и курсы" current="payments" dark={dark} p={p} toggleTheme={toggleTheme} />

      {error ? <p style={{ ...card, color: "#A80000", margin: 0, padding: 12 }}>{error}</p> : null}
      {notice ? (
        <p style={{ ...card, color: "#0f7b3f", margin: 0, padding: 12 }}>{notice}</p>
      ) : null}

      <section style={{ ...card, display: "grid", gap: 12 }}>
        <h2 style={{ fontSize: 16, margin: 0 }}>Платёжные инструменты</h2>
        <form onSubmit={(event) => void saveAccount(event)} style={{ display: "grid", gap: 10 }}>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <label style={{ ...field, flex: "1 1 200px" }}>
              <span style={labelStyle}>Название</span>
              <input
                value={accountName}
                onChange={(event) => setAccountName(event.target.value)}
                style={input}
                placeholder="Карта Тинькофф …1234"
                required
              />
            </label>
            <label style={{ ...field, width: 140 }}>
              <span style={labelStyle}>Способ</span>
              <select
                value={accountKind}
                onChange={(event) => setAccountKind(event.target.value)}
                style={input}
              >
                {PAYMENT_METHODS.map((method) => (
                  <option key={method} value={method}>
                    {PAYMENT_METHOD_LABELS[method]}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ ...field, flex: "1 1 220px" }}>
              <span style={labelStyle}>Реквизиты (без секретов)</span>
              <input
                value={accountId}
                onChange={(event) => setAccountId(event.target.value)}
                style={input}
                placeholder="**** 1234 / e-mail PayPal / 0x…"
              />
            </label>
            <label style={{ ...field, width: 100 }}>
              <span style={labelStyle}>Валюта</span>
              <input
                value={currency}
                onChange={(event) => setCurrency(event.target.value)}
                style={input}
                maxLength={3}
              />
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, height: 38 }}>
              <input
                type="checkbox"
                checked={isEnabled}
                onChange={(event) => setIsEnabled(event.target.checked)}
              />
              Включён
            </label>
            <label style={{ ...field, flex: "1 1 200px" }}>
              <span style={labelStyle}>Комментарий</span>
              <input
                value={accountComment}
                onChange={(event) => setAccountComment(event.target.value)}
                style={input}
              />
            </label>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="submit" style={button} disabled={saving}>
              {editingAccountId ? "Сохранить изменения" : "Добавить инструмент"}
            </button>
            {editingAccountId ? (
              <button type="button" onClick={resetAccountForm} style={secondary}>
                Отмена
              </button>
            ) : null}
          </div>
        </form>

        {accounts === null ? (
          <p style={{ margin: 0, color: p.muted }}>Загружаем…</p>
        ) : accounts.length === 0 ? (
          <p style={{ margin: 0, color: p.muted }}>Инструментов нет.</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
              <thead>
                <tr style={{ textAlign: "left", color: p.muted }}>
                  <th style={{ padding: 6 }}>Название</th>
                  <th style={{ padding: 6 }}>Способ</th>
                  <th style={{ padding: 6 }}>Реквизиты</th>
                  <th style={{ padding: 6 }}>Валюта</th>
                  <th style={{ padding: 6 }}>Статус</th>
                  <th style={{ padding: 6 }} />
                </tr>
              </thead>
              <tbody>
                {accounts.map((account) => (
                  <tr key={account.id} style={{ borderTop: `1px solid ${p.rowBorder}` }}>
                    <td style={{ padding: 6, fontWeight: 600 }}>
                      {account.name}
                      {account.comment ? (
                        <span style={{ display: "block", fontWeight: 400, color: p.muted, fontSize: 12 }}>
                          {account.comment}
                        </span>
                      ) : null}
                    </td>
                    <td style={{ padding: 6 }}>
                      {PAYMENT_METHOD_LABELS[account.kind] ?? account.kind}
                    </td>
                    <td style={{ padding: 6 }}>{account.accountId || "—"}</td>
                    <td style={{ padding: 6 }}>{account.currency}</td>
                    <td style={{ padding: 6 }}>{account.isEnabled ? "Включён" : "Отключён"}</td>
                    <td style={{ padding: 6, whiteSpace: "nowrap" }}>
                      <button
                        type="button"
                        onClick={() => startEditAccount(account)}
                        style={{ ...secondary, height: 30, fontSize: 13, marginRight: 6 }}
                      >
                        Изменить
                      </button>
                      <button
                        type="button"
                        onClick={() => void removeAccount(account)}
                        style={{ ...secondary, height: 30, fontSize: 13 }}
                      >
                        Удалить
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section style={{ ...card, display: "grid", gap: 12 }}>
        <h2 style={{ fontSize: 16, margin: 0 }}>Курсы валют (1 USD = rate ₽)</h2>
        <form onSubmit={(event) => void saveRate(event)} style={{ display: "grid", gap: 10 }}>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <label style={{ ...field, width: 200 }}>
              <span style={labelStyle}>Источник</span>
              <select
                value={source}
                onChange={(event) => setSource(event.target.value)}
                style={input}
              >
                {EXCHANGE_RATE_SOURCES.map((value) => (
                  <option key={value} value={value}>
                    {EXCHANGE_RATE_SOURCE_LABELS[value]}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ ...field, width: 140 }}>
              <span style={labelStyle}>Курс</span>
              <input
                value={rate}
                onChange={(event) => setRate(event.target.value)}
                style={input}
                inputMode="decimal"
                placeholder="92,5"
                required
              />
            </label>
            <label style={{ ...field, width: 170 }}>
              <span style={labelStyle}>Дата</span>
              <input
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value)}
                style={input}
                required
              />
            </label>
            {source === "freedom" ? (
              <label style={{ ...field, width: 190 }}>
                <span style={labelStyle}>Сумма пополнения, ₽</span>
                <input
                  value={amountRUB}
                  onChange={(event) => setAmountRUB(event.target.value)}
                  style={input}
                  inputMode="numeric"
                  required
                />
              </label>
            ) : null}
            <label style={{ ...field, flex: "1 1 220px" }}>
              <span style={labelStyle}>Комментарий</span>
              <input
                value={rateComment}
                onChange={(event) => setRateComment(event.target.value)}
                style={input}
              />
            </label>
          </div>
          {source === "freedom" ? (
            <p style={{ margin: 0, fontSize: 13, color: p.muted }}>
              Первое пополнение месяца до 25 000 ₽ включительно — курс без надбавки;
              все последующие пополнения — курс + 1%.
            </p>
          ) : null}
          <div>
            <button type="submit" style={button} disabled={saving}>
              Зафиксировать курс
            </button>
          </div>
        </form>

        {rates === null ? (
          <p style={{ margin: 0, color: p.muted }}>Загружаем…</p>
        ) : rates.length === 0 ? (
          <p style={{ margin: 0, color: p.muted }}>Курсов пока нет.</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
              <thead>
                <tr style={{ textAlign: "left", color: p.muted }}>
                  <th style={{ padding: 6 }}>Дата</th>
                  <th style={{ padding: 6 }}>Источник</th>
                  <th style={{ padding: 6 }}>Курс</th>
                  <th style={{ padding: 6 }}>Пополнение</th>
                  <th style={{ padding: 6 }}>Комментарий</th>
                </tr>
              </thead>
              <tbody>
                {rates.map((item) => (
                  <tr key={item.id} style={{ borderTop: `1px solid ${p.rowBorder}` }}>
                    <td style={{ padding: 6 }}>{formatDate(item.date)}</td>
                    <td style={{ padding: 6 }}>
                      {EXCHANGE_RATE_SOURCE_LABELS[item.source] ?? item.source}
                    </td>
                    <td style={{ padding: 6, fontWeight: 600 }}>{formatRate(item.rate)} ₽</td>
                    <td style={{ padding: 6 }}>
                      {item.amountRUB !== null
                        ? `${new Intl.NumberFormat("ru-RU").format(item.amountRUB)} ₽`
                        : "—"}
                      {item.isSubsequent ? (
                        <span style={{ color: "#b45309", fontSize: 12 }}> · +1%</span>
                      ) : null}
                    </td>
                    <td style={{ padding: 6 }}>{item.comment || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
