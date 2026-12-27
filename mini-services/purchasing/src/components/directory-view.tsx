"use client";

// Справочник поставщиков или форвардеров в стиле админки сайта:
// список в карточке, добавление/редактирование — в модальном окне.
// У поставщика вместо ручных адресов выбирается «Форвардер по умолчанию»:
// его адрес автоматически подставляется как адрес приёма заказа.

import { useCallback, useEffect, useMemo, useState } from "react";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { AdminPageHeader, AdminShell, type AdminSection } from "@/components/admin-shell";
import { TimeDialPicker } from "@/components/time-dial-picker";
import { UsCityInput, UsStateSelect, UsStreetInput, UsZipInput } from "@/components/us-address-fields";
import { WeekDayPicker } from "@/components/week-day-picker";
import type { AddressView, ForwarderView, SupplierView } from "@/lib/admin-types";
import { normalizeUsStateValue, usStateLabel } from "@/lib/us-states";
import { searchCountries, type CountryOption } from "@/lib/countries";
import { SUPPLIER_STATUS_CLASSES, SUPPLIER_STATUS_LABELS } from "@/lib/purchase-ui";
import { cn } from "@/lib/utils";
import {
  Building2,
  ChevronDown,
  House,
  Loader2,
  PackageCheck,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";

interface AddressForm {
  id?: string;
  country: string;
  label: string;
  firstName: string;
  lastName: string;
  city: string;
  line1: string;
  line2: string;
  zip: string;
  state: string;
  workDays: string;
  workTimeFrom: string;
  workTimeTo: string;
  phone: string;
  isDefault: boolean;
}

interface DirectoryItem {
  id: string;
  name: string;
  country: string;
  status: string;
  comment: string;
  addresses: AddressView[];
  count: number;
  defaultForwarderId: string | null;
  defaultForwarderAddressId: string | null;
  defaultForwarderName: string | null;
  defaultSuppliersCount: number;
}

interface DirectoryForm {
  name: string;
  country: string;
  status: string;
  comment: string;
  defaultForwarderId: string;
  defaultForwarderAddressId: string;
  addresses: AddressForm[];
}

const EMPTY_ADDRESS: AddressForm = {
  country: "",
  label: "",
  firstName: "",
  lastName: "",
  city: "",
  line1: "",
  line2: "",
  zip: "",
  state: "",
  workDays: "",
  workTimeFrom: "",
  workTimeTo: "",
  phone: "",
  isDefault: false,
};

const EMPTY_FORM: DirectoryForm = {
  name: "",
  country: "",
  status: "active",
  comment: "",
  defaultForwarderId: "",
  defaultForwarderAddressId: "",
  addresses: [],
};

const NO_FORWARDER = "__none__";
const NO_FORWARDER_FILTER = "none";

const FILTER_SELECT_CLASS =
  "h-9 rounded-full border border-gray-300 bg-white px-3 text-sm text-gray-700 shadow-xs outline-none transition-colors focus-visible:border-[#CC0000] focus-visible:ring-[3px] focus-visible:ring-[#CC0000]/20 dark:border-white/15 dark:bg-[#18181b] dark:text-gray-200";

// Поля модалки — по макету формы адреса сайта: подпись плавает на рамке поля
function FloatingInput({
  id,
  label,
  value,
  onChange,
  required = false,
  placeholder = " ",
  readOnly = false,
  className,
}: {
  id: string;
  label: string;
  value: string;
  onChange?: (value: string) => void;
  required?: boolean;
  placeholder?: string;
  readOnly?: boolean;
  className?: string;
}) {
  return (
    <div className="group relative">
      <Input
        id={id}
        value={value}
        onChange={(event) => onChange?.(event.target.value)}
        placeholder={placeholder}
        required={required}
        readOnly={readOnly}
        className={cn(
          "h-11 rounded-xl border-gray-400 bg-transparent px-3 text-base placeholder:text-transparent focus-visible:border-[#CC0000] focus-visible:ring-[#CC0000]/20 md:text-base dark:bg-input/30",
          readOnly && "bg-[#F7F7F7] text-gray-700 dark:bg-input/30",
          className,
        )}
      />
      <label
        htmlFor={id}
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 bg-background px-1 text-base text-gray-500 transition-all duration-150 group-focus-within:top-0 group-focus-within:text-xs group-focus-within:text-gray-600 group-has-[input:not(:placeholder-shown)]:top-0 group-has-[input:not(:placeholder-shown)]:text-xs group-has-[input:not(:placeholder-shown)]:text-gray-600"
      >
        {label}
        {required ? " *" : ""}
      </label>
    </div>
  );
}

// Поле «Страна» с живыми подсказками при вводе: ищет по коду, русскому
// и английскому названию; выбор подставляет ISO-код (US, DE, …).
function FloatingCountryInput({
  id,
  label,
  value,
  onChange,
  required = false,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const suggestions = useMemo<CountryOption[]>(
    () => (focused ? searchCountries(value) : []),
    [focused, value],
  );
  const showList = focused && suggestions.length > 0;
  const safeActiveIndex = Math.min(activeIndex, Math.max(0, suggestions.length - 1));

  const selectCountry = (country: CountryOption) => {
    onChange(country.code);
    setFocused(false);
    setActiveIndex(0);
  };

  return (
    <div className="relative">
      <div className="group relative">
        <Input
          id={id}
          value={value}
          onChange={(event) => {
            onChange(event.target.value);
            setFocused(true);
            setActiveIndex(0);
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setFocused(true);
              setActiveIndex((index) =>
                Math.min(Math.max(0, suggestions.length - 1), index + 1),
              );
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setActiveIndex((index) => Math.max(0, index - 1));
            } else if (event.key === "Enter" && showList) {
              event.preventDefault();
              const country = suggestions[safeActiveIndex];
              if (country) selectCountry(country);
            } else if (event.key === "Escape") {
              setFocused(false);
            } else if (event.key === "Tab") {
              setFocused(false);
            }
          }}
          placeholder=" "
          required={required}
          autoComplete="off"
          role="combobox"
          aria-expanded={showList}
          aria-autocomplete="list"
          className="h-11 rounded-xl border-gray-400 bg-transparent px-3 pr-9 text-base placeholder:text-transparent focus-visible:border-[#CC0000] focus-visible:ring-[#CC0000]/20 md:text-base dark:bg-input/30"
        />
        <label
          htmlFor={id}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 bg-background px-1 text-base text-gray-500 transition-all duration-150 group-focus-within:top-0 group-focus-within:text-xs group-focus-within:text-gray-600 group-has-[input:not(:placeholder-shown)]:top-0 group-has-[input:not(:placeholder-shown)]:text-xs group-has-[input:not(:placeholder-shown)]:text-gray-600"
        >
          {label}
          {required ? " *" : ""}
        </label>
        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-gray-500" />
      </div>
      {showList ? (
        <ul
          role="listbox"
          aria-label="Подсказки стран"
          className="absolute inset-x-0 top-full z-40 mt-1 max-h-64 overflow-y-auto rounded-xl border border-gray-200 bg-white py-1 shadow-lg dark:border-white/10 dark:bg-[#18181b]"
        >
          {suggestions.map((country, index) => (
            <li key={country.code}>
              <button
                type="button"
                role="option"
                aria-selected={index === safeActiveIndex}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => selectCountry(country)}
                className={cn(
                  "flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-gray-800 hover:bg-gray-100 dark:text-gray-100 dark:hover:bg-white/10",
                  index === safeActiveIndex && "bg-gray-50 dark:bg-white/10",
                )}
              >
                <span className="w-7 shrink-0 font-mono text-xs font-semibold text-[#CC0000]">
                  {country.code}
                </span>
                <span className="truncate">{country.name}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function FloatingSelect({
  id,
  label,
  value,
  onValueChange,
  options,
  required = false,
}: {
  id: string;
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
  required?: boolean;
}) {
  const hasValue = value !== "" && value !== NO_FORWARDER;
  return (
    <div className="group relative">
      <Select value={value || NO_FORWARDER} onValueChange={onValueChange}>
        <SelectTrigger
          id={id}
          className="h-11 w-full rounded-xl border-gray-400 bg-transparent px-3 text-base shadow-none data-[size=default]:h-11 focus-visible:border-[#CC0000] focus-visible:ring-[#CC0000]/20 dark:bg-input/30 [&_svg:not([class*='text-'])]:text-gray-500"
        >
          <SelectValue placeholder=" " />
        </SelectTrigger>
        <SelectContent position="popper" className="rounded-xl">
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-gray-500" />
      <label
        htmlFor={id}
        className={cn(
          "pointer-events-none absolute left-3 -translate-y-1/2 bg-background px-1 transition-all duration-150 group-focus-within:top-0 group-focus-within:text-xs group-focus-within:text-gray-600",
          hasValue ? "top-0 text-xs text-gray-600" : "top-1/2 text-base text-gray-500",
        )}
      >
        {label}
        {required ? " *" : ""}
      </label>
    </div>
  );
}

function statusChipClass(status: string): string {
  return SUPPLIER_STATUS_CLASSES[status] ?? "bg-gray-100 text-gray-600";
}

export function DirectoryView({ kind }: { kind: "suppliers" | "forwarders" }) {
  const isSuppliers = kind === "suppliers";
  const [items, setItems] = useState<DirectoryItem[] | null>(null);
  const [forwarders, setForwarders] = useState<ForwarderView[]>([]);
  const [pageError, setPageError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ id: string | null } | null>(null);
  const [addressEditor, setAddressEditor] = useState<{
    index: number;
    draft: AddressForm;
  } | null>(null);
  const [form, setForm] = useState<DirectoryForm>({ ...EMPTY_FORM, addresses: [] });
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<DirectoryItem | null>(null);
  const [supplierFilter, setSupplierFilter] = useState("all");
  const [countryFilter, setCountryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [forwarderFilter, setForwarderFilter] = useState("all");

  const labels = isSuppliers
    ? {
        title: "Поставщики",
        description: "Магазины и площадки, у которых заказываем товары для каталога",
        add: "Добавить поставщика",
        one: "поставщика",
        section: "suppliers" as AdminSection,
        count: "Заказов",
        cardTitle: "Справочник поставщиков",
        cardHint: "Адрес приёма заказа подставляется из форвардера по умолчанию",
      }
    : {
        title: "Форвардеры",
        description:
          "Организации-получатели за границей; их адрес по умолчанию подставляется поставщикам",
        add: "Добавить форвардера",
        one: "форвардера",
        section: "forwarders" as AdminSection,
        count: "Отправок",
        cardTitle: "Справочник форвардеров",
        cardHint: "Адрес по умолчанию можно выбрать у поставщика как форвардер по умолчанию",
      };

  const load = useCallback(async () => {
    setPageError(null);
    try {
      const response = await fetch(`/api/admin/${kind}`, { cache: "no-store" });
      if (!response.ok) throw new Error("load");
      const data = (await response.json()) as Record<string, unknown>;

      if (isSuppliers) {
        const raw = (data.suppliers ?? []) as SupplierView[];
        setItems(
          raw.map((item) => ({
            id: item.id,
            name: item.name,
            country: item.country,
            status: item.status,
            comment: item.comment,
            addresses: item.addresses,
            count: item._count.orders,
            defaultForwarderId: item.defaultForwarderId,
            defaultForwarderAddressId: item.defaultForwarderAddressId ?? null,
            defaultForwarderName: item.defaultForwarder?.name ?? null,
            defaultSuppliersCount: 0,
          })),
        );
        const forwarderResponse = await fetch("/api/admin/forwarders", {
          cache: "no-store",
        }).catch(() => null);
        if (forwarderResponse?.ok) {
          const forwarderData = (await forwarderResponse.json()) as {
            forwarders: ForwarderView[];
          };
          setForwarders(forwarderData.forwarders);
        }
      } else {
        const raw = (data.forwarders ?? []) as ForwarderView[];
        setItems(
          raw.map((item) => ({
            id: item.id,
            name: item.name,
            country: item.country,
            status: item.status,
            comment: item.comment,
            addresses: item.addresses,
            count: item._count.shipments,
            defaultForwarderId: null,
            defaultForwarderAddressId: null,
            defaultForwarderName: null,
            defaultSuppliersCount: item._count.defaultForSuppliers,
          })),
        );
      }
    } catch {
      setPageError("Не удалось загрузить список");
      setItems([]);
    }
  }, [isSuppliers, kind]);

  useEffect(() => {
    void load();
  }, [load]);

  const openCreate = () => {
    setForm({ ...EMPTY_FORM, addresses: [] });
    setAddressEditor(null);
    setFormError(null);
    setDialog({ id: null });
  };

  const openEdit = (item: DirectoryItem) => {
    const mappedAddresses = item.addresses.map((address) => {
      const legacy = !address.line1 && !address.city && !address.state && !address.zip;
      const recipientParts = (address.recipient ?? "").trim().split(/\s+/).filter(Boolean);
      return {
        id: address.id,
        country: address.country,
        label: address.label,
        firstName: address.firstName || (legacy ? (recipientParts[0] ?? "") : ""),
        lastName: address.lastName || (legacy ? recipientParts.slice(1).join(" ") : ""),
        city: address.city ?? "",
        line1: address.line1 || (legacy ? address.address : ""),
        line2: address.line2 ?? "",
        zip: address.zip ?? "",
        state: (address.country || item.country).trim().toUpperCase() === "US"
          ? normalizeUsStateValue(address.state ?? "")
          : (address.state ?? ""),
        workDays: address.workDays ?? "",
        workTimeFrom: address.workTimeFrom ?? "",
        workTimeTo: address.workTimeTo ?? "",
        phone: address.phone ?? "",
        isDefault: address.isDefault,
      };
    });
    setForm({
      name: item.name,
      country: item.country,
      status: item.status,
      comment: item.comment,
      defaultForwarderId: item.defaultForwarderId ?? "",
      defaultForwarderAddressId: item.defaultForwarderAddressId ?? "",
      addresses: mappedAddresses,
    });
    setAddressEditor(null);
    setFormError(null);
    setDialog({ id: item.id });
  };

  const closeDialog = () => {
    setDialog(null);
    setAddressEditor(null);
    setFormError(null);
  };

  const selectedForwarder = forwarders.find((value) => value.id === form.defaultForwarderId);
  const forwarderAddresses = selectedForwarder?.addresses ?? [];
  const selectedForwarderAddress = selectedForwarder
    ? (forwarderAddresses.find((address) => address.id === form.defaultForwarderAddressId) ??
      forwarderAddresses.find((address) => address.isDefault) ??
      forwarderAddresses[0])
    : undefined;
  const autoAddressText = selectedForwarderAddress
    ? [selectedForwarderAddress.address, selectedForwarderAddress.country]
        .filter(Boolean)
        .join(", ")
    : "";
  const forwarderAddressOption = (address: AddressView) => {
    const label =
      [address.label.trim(), address.address, address.country]
        .filter(Boolean)
        .join(", ") || "Адрес";
    return address.isDefault ? `★ ${label}` : label;
  };

  const openAddressCreate = () => {
    setAddressEditor({
      index: -1,
      draft: { ...EMPTY_ADDRESS, isDefault: form.addresses.length === 0 },
    });
  };

  const openAddressEdit = (index: number) => {
    setAddressEditor({ index, draft: { ...form.addresses[index] } });
  };

  const patchAddressDraft = (patch: Partial<AddressForm>) => {
    setAddressEditor((current) =>
      current ? { ...current, draft: { ...current.draft, ...patch } } : current,
    );
  };

  const isUsAddress =
    (addressEditor?.draft.country || form.country).trim().toUpperCase() === "US";

  const saveAddressDraft = (event: React.FormEvent) => {
    event.preventDefault();
    if (!addressEditor) return;
    const draft: AddressForm = {
      ...addressEditor.draft,
      country: addressEditor.draft.country.trim() || form.country.trim(),
    };
    setForm((current) => {
      const addresses = current.addresses.map((address) => ({ ...address }));
      if (draft.isDefault) {
        for (const address of addresses) address.isDefault = false;
      }
      if (addressEditor.index < 0) {
        addresses.push({ ...draft, isDefault: draft.isDefault || addresses.length === 0 });
      } else {
        addresses[addressEditor.index] = draft;
      }
      if (addresses.length > 0 && !addresses.some((address) => address.isDefault)) {
        addresses[0] = { ...addresses[0], isDefault: true };
      }
      return { ...current, addresses };
    });
    setAddressEditor(null);
  };

  const removeAddress = (index: number) => {
    setForm((current) => {
      const addresses = current.addresses
        .filter((_, i) => i !== index)
        .map((address) => ({ ...address }));
      if (addresses.length > 0 && !addresses.some((address) => address.isDefault)) {
        addresses[0] = { ...addresses[0], isDefault: true };
      }
      return { ...current, addresses };
    });
  };

  const makeDefaultAddress = (index: number) => {
    setForm((current) => ({
      ...current,
      addresses: current.addresses.map((address, i) => ({
        ...address,
        isDefault: i === index,
      })),
    }));
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!dialog) return;
    setFormError(null);
    setSaving(true);

    const payload = isSuppliers
      ? {
          name: form.name.trim(),
          country: form.country.trim(),
          status: form.status,
          comment: form.comment.trim(),
          defaultForwarderId: form.defaultForwarderId || null,
          defaultForwarderAddressId: form.defaultForwarderId
            ? (selectedForwarderAddress?.id ?? (form.defaultForwarderAddressId || null))
            : null,
        }
      : {
          name: form.name.trim(),
          country: form.country.trim(),
          status: form.status,
          comment: form.comment.trim(),
          addresses: form.addresses.map((address) => ({
            ...(address.id ? { id: address.id } : {}),
            country: address.country.trim() || form.country.trim(),
            label: address.label,
            firstName: address.firstName.trim(),
            lastName: address.lastName.trim(),
            city: address.city.trim(),
            line1: address.line1.trim(),
            line2: address.line2.trim(),
            zip: address.zip.trim(),
            state: address.state.trim(),
            workDays: address.workDays.trim(),
            workTimeFrom: address.workTimeFrom.trim(),
            workTimeTo: address.workTimeTo.trim(),
            phone: address.phone.trim(),
            isDefault: address.isDefault,
          })),
        };

    const response = await fetch(
      dialog.id ? `/api/admin/${kind}/${dialog.id}` : `/api/admin/${kind}`,
      {
        method: dialog.id ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
    ).catch(() => null);
    setSaving(false);

    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setFormError(data?.error ?? "Не удалось сохранить");
      return;
    }
    closeDialog();
    await load();
  };

  const confirmDelete = async () => {
    const item = deleting;
    if (!item) return;
    setDeleting(null);
    setPageError(null);
    const response = await fetch(`/api/admin/${kind}/${item.id}`, { method: "DELETE" }).catch(
      () => null,
    );
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setPageError(data?.error ?? "Не удалось удалить");
      return;
    }
    await load();
  };

  const EmptyIcon = isSuppliers ? Building2 : PackageCheck;

  const supplierFilterOptions = useMemo(
    () => [...(items ?? [])].sort((a, b) => a.name.localeCompare(b.name, "ru")),
    [items],
  );
  const countryFilterOptions = useMemo(() => {
    const set = new Set<string>();
    for (const item of items ?? []) {
      const country = item.country.trim();
      if (country) set.add(country);
    }
    return [...set].sort((a, b) => a.localeCompare(b, "ru"));
  }, [items]);
  const forwarderFilterOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const forwarder of forwarders) map.set(forwarder.id, forwarder.name);
    for (const item of items ?? []) {
      if (item.defaultForwarderId && item.defaultForwarderName) {
        map.set(item.defaultForwarderId, item.defaultForwarderName);
      }
    }
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1], "ru"));
  }, [forwarders, items]);

  const hasActiveFilters =
    supplierFilter !== "all" ||
    countryFilter !== "all" ||
    statusFilter !== "all" ||
    forwarderFilter !== "all";

  const filteredItems = useMemo(() => {
    if (items === null) return null;
    if (!isSuppliers) return items;
    return items.filter((item) => {
      if (supplierFilter !== "all" && item.id !== supplierFilter) return false;
      if (countryFilter !== "all" && item.country !== countryFilter) return false;
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (forwarderFilter === NO_FORWARDER_FILTER) {
        if (item.defaultForwarderId !== null) return false;
      } else if (
        forwarderFilter !== "all" &&
        item.defaultForwarderId !== forwarderFilter
      ) {
        return false;
      }
      return true;
    });
  }, [items, isSuppliers, supplierFilter, countryFilter, statusFilter, forwarderFilter]);

  const resetFilters = () => {
    setSupplierFilter("all");
    setCountryFilter("all");
    setStatusFilter("all");
    setForwarderFilter("all");
  };

  return (
    <AdminShell active={labels.section}>
      <AdminPageHeader title={labels.title} description={labels.description} />

      {pageError ? (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-[#F5C2C2] bg-[#FCE8E8] px-4 py-3 text-sm text-[#A80000] dark:border-white/15"
        >
          {pageError}
        </div>
      ) : null}

      <div className="rounded-xl border border-gray-200 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-gray-900">{labels.cardTitle}</h2>
            <p className="mt-0.5 text-xs text-gray-500">{labels.cardHint}</p>
          </div>
          <Button
            type="button"
            onClick={openCreate}
            className="ml-auto h-10 rounded-full bg-[#CC0000] px-4 text-white hover:bg-[#A80000]"
          >
            <Plus className="size-4" aria-hidden="true" />
            {labels.add}
          </Button>
        </div>

        {isSuppliers ? (
          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Фильтр по поставщику"
              value={supplierFilter}
              onChange={(event) => setSupplierFilter(event.target.value)}
              className={FILTER_SELECT_CLASS}
            >
              <option value="all">Все поставщики</option>
              {supplierFilterOptions.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Фильтр по стране"
              value={countryFilter}
              onChange={(event) => setCountryFilter(event.target.value)}
              className={FILTER_SELECT_CLASS}
            >
              <option value="all">Все страны</option>
              {countryFilterOptions.map((country) => (
                <option key={country} value={country}>
                  {country}
                </option>
              ))}
            </select>
            <select
              aria-label="Фильтр по статусу"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              className={FILTER_SELECT_CLASS}
            >
              <option value="all">Все статусы</option>
              <option value="active">{SUPPLIER_STATUS_LABELS.active}</option>
              <option value="suspended">{SUPPLIER_STATUS_LABELS.suspended}</option>
            </select>
            <select
              aria-label="Фильтр по форвардеру по умолчанию"
              value={forwarderFilter}
              onChange={(event) => setForwarderFilter(event.target.value)}
              className={FILTER_SELECT_CLASS}
            >
              <option value="all">Все форвардеры</option>
              <option value={NO_FORWARDER_FILTER}>— без форвардера —</option>
              {forwarderFilterOptions.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
            {hasActiveFilters ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={resetFilters}
                className="h-9 rounded-full px-3 text-gray-500 hover:bg-gray-100 hover:text-gray-900"
              >
                <X className="size-3.5" aria-hidden="true" />
                Сбросить
              </Button>
            ) : null}
            {filteredItems ? (
              <span className="ml-auto text-xs text-gray-400">
                Показано {filteredItems.length} из {items?.length ?? 0}
              </span>
            ) : null}
          </div>
        ) : null}

        <div className="mt-4">
          {items === null ? (
            <div className="space-y-2.5">
              {Array.from({ length: 4 }, (_, index) => (
                <Skeleton key={index} className="h-14 w-full rounded-lg" />
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-gray-300 py-12 text-center">
              <EmptyIcon className="size-10 text-gray-300" aria-hidden="true" />
              <p className="text-sm font-bold text-gray-900">
                {isSuppliers ? "Поставщиков пока нет" : "Форвардеров пока нет"}
              </p>
              <p className="max-w-xs text-xs text-gray-500">
                {isSuppliers
                  ? "Добавьте первого — он появится в выборе поставщика при создании заказа"
                  : "Добавьте первого — его адрес можно будет выбрать форвардером по умолчанию у поставщика"}
              </p>
            </div>
          ) : filteredItems && filteredItems.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-gray-300 py-12 text-center">
              <p className="text-sm font-bold text-gray-900">По фильтрам ничего не найдено</p>
              <p className="max-w-xs text-xs text-gray-500">
                Измените условия фильтрации или сбросьте фильтры
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={resetFilters}
                className="mt-1 h-8 rounded-full border-gray-300"
              >
                Сбросить фильтры
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-gray-100 hover:bg-transparent">
                    <TableHead>{isSuppliers ? "Поставщик" : "Форвардер"}</TableHead>
                    <TableHead>Страна</TableHead>
                    <TableHead>Статус</TableHead>
                    {isSuppliers ? (
                      <TableHead>Форвардер по умолчанию</TableHead>
                    ) : (
                      <TableHead>Адреса приёма</TableHead>
                    )}
                    {isSuppliers ? null : <TableHead>Поставщиков</TableHead>}
                    <TableHead>{labels.count}</TableHead>
                    <TableHead className="w-[88px]" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(filteredItems ?? []).map((item) => (
                    <TableRow key={item.id} className="border-gray-100">
                      <TableCell className="min-w-[180px]">
                        <p className="text-sm font-semibold text-gray-900">{item.name}</p>
                        {item.comment ? (
                          <p className="mt-0.5 text-xs text-gray-500">{item.comment}</p>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-sm text-gray-700">
                        {item.country || "—"}
                      </TableCell>
                      <TableCell>
                        <span
                          className={cn(
                            "inline-flex rounded-full px-2.5 py-1 text-xs font-semibold leading-none",
                            statusChipClass(item.status),
                          )}
                        >
                          {SUPPLIER_STATUS_LABELS[item.status] ?? item.status}
                        </span>
                      </TableCell>
                      {isSuppliers ? (
                        <TableCell className="text-sm text-gray-700">
                          {item.defaultForwarderName || <span className="text-gray-400">—</span>}
                          {item.addresses[0] ? (
                            <p className="mt-0.5 max-w-[320px] truncate text-xs text-gray-400">
                              {item.addresses[0].address}
                            </p>
                          ) : null}
                        </TableCell>
                      ) : (
                        <TableCell className="min-w-[240px]">
                          {item.addresses.length === 0 ? (
                            <span className="text-gray-400">—</span>
                          ) : (
                            <div className="grid gap-1">
                              {item.addresses.map((address) => (
                                <div key={address.id} className="text-xs text-gray-600">
                                  <p>
                                    {address.isDefault ? "★ " : ""}
                                    {address.label ? `${address.label}: ` : ""}
                                    {address.address}
                                    {address.country ? ` (${address.country})` : ""}
                                  </p>
                                  {address.recipient || address.phone ? (
                                    <p className="text-gray-400">
                                      {[address.recipient, address.phone]
                                        .filter(Boolean)
                                        .join(" · ")}
                                    </p>
                                  ) : null}
                                  {address.workDays || address.workTimeFrom || address.workTimeTo ? (
                                    <p className="text-gray-400">
                                      {[
                                        address.workDays,
                                        [address.workTimeFrom, address.workTimeTo]
                                          .filter(Boolean)
                                          .join("–"),
                                      ]
                                        .filter(Boolean)
                                        .join(" · ")}
                                    </p>
                                  ) : null}
                                </div>
                              ))}
                            </div>
                          )}
                        </TableCell>
                      )}
                      {isSuppliers ? null : (
                        <TableCell>
                          <span
                            className={cn(
                              "inline-flex rounded-full px-2.5 py-1 text-xs font-semibold leading-none",
                              item.defaultSuppliersCount === 0
                                ? "bg-gray-100 text-gray-400"
                                : "bg-[#FCE8E8] text-[#CC0000]",
                            )}
                          >
                            {item.defaultSuppliersCount}
                          </span>
                        </TableCell>
                      )}
                      <TableCell>
                        <span
                          className={cn(
                            "inline-flex rounded-full px-2.5 py-1 text-xs font-semibold leading-none",
                            item.count === 0
                              ? "bg-gray-100 text-gray-400"
                              : "bg-[#FCE8E8] text-[#CC0000]",
                          )}
                        >
                          {item.count}
                        </span>
                      </TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => openEdit(item)}
                            aria-label={`Редактировать: ${item.name}`}
                            title="Редактировать"
                            className="size-9 rounded-full text-gray-600 hover:bg-gray-100 hover:text-gray-900"
                          >
                            <Pencil className="size-4" aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => setDeleting(item)}
                            aria-label={`Удалить: ${item.name}`}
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

      {/* Модалка добавления/редактирования */}
      <Dialog open={dialog !== null} onOpenChange={(open) => (!open ? closeDialog() : null)}>
        <DialogContent className={cn("sm:max-w-xl", !isSuppliers && "sm:max-w-2xl")}>
          <DialogHeader>
            <DialogTitle>
              {dialog?.id === null || dialog === null
                ? isSuppliers
                  ? "Новый поставщик"
                  : "Новый форвардер"
                : isSuppliers
                  ? "Редактирование поставщика"
                  : "Редактирование форвардера"}
            </DialogTitle>
            <DialogDescription>
              {isSuppliers
                ? "Поставщик появится в выборе при создании заказа поставщику"
                : "Адрес по умолчанию форвардера подставляется поставщикам"}
            </DialogDescription>
          </DialogHeader>

          <form id="directory-form" onSubmit={(event) => void save(event)} className="grid gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <FloatingInput
                  id="directory-name"
                  label={isSuppliers ? "Название поставщика" : "Название форвардера"}
                  value={form.name}
                  onChange={(value) => setForm((current) => ({ ...current, name: value }))}
                  required
                />
              </div>
              <FloatingCountryInput
                id="directory-country"
                label="Страна"
                value={form.country}
                onChange={(value) => setForm((current) => ({ ...current, country: value }))}
                required
              />
              <FloatingSelect
                id="directory-status"
                label="Статус"
                value={form.status}
                onValueChange={(value) => setForm((current) => ({ ...current, status: value }))}
                options={[
                  { value: "active", label: SUPPLIER_STATUS_LABELS.active },
                  { value: "suspended", label: SUPPLIER_STATUS_LABELS.suspended },
                ]}
              />

              {isSuppliers ? (
                <>
                  <div className="sm:col-span-2">
                    <FloatingSelect
                      id="directory-forwarder"
                      label="Форвардер по умолчанию"
                      value={form.defaultForwarderId}
                      onValueChange={(value) => {
                        const nextForwarderId = value === NO_FORWARDER ? "" : value;
                        const nextForwarder = forwarders.find(
                          (forwarder) => forwarder.id === nextForwarderId,
                        );
                        const nextAddress =
                          nextForwarder?.addresses.find((address) => address.isDefault) ??
                          nextForwarder?.addresses[0];
                        setForm((current) => ({
                          ...current,
                          defaultForwarderId: nextForwarderId,
                          defaultForwarderAddressId: nextAddress?.id ?? "",
                        }));
                      }}
                      options={[
                        { value: NO_FORWARDER, label: "— не выбран —" },
                        ...forwarders.map((forwarder) => ({
                          value: forwarder.id,
                          label: forwarder.name,
                        })),
                      ]}
                    />
                  </div>
                  {form.defaultForwarderId ? (
                    <div className="sm:col-span-2">
                      {forwarderAddresses.length > 1 ? (
                        <FloatingSelect
                          id="directory-forwarder-address"
                          label="Адрес приёма заказа"
                          value={selectedForwarderAddress?.id ?? ""}
                          onValueChange={(value) =>
                            setForm((current) => ({
                              ...current,
                              defaultForwarderAddressId: value,
                            }))
                          }
                          options={forwarderAddresses.map((address) => ({
                            value: address.id,
                            label: forwarderAddressOption(address),
                          }))}
                        />
                      ) : (
                        <FloatingInput
                          id="directory-auto-address"
                          label="Адрес приёма заказа (подставится автоматически)"
                          value={autoAddressText}
                          readOnly
                          placeholder=" "
                        />
                      )}
                      {forwarderAddresses.length === 0 ? (
                        <p className="mt-1.5 text-sm text-[#B45309]">
                          У выбранного форвардера нет адреса — добавьте его в разделе
                          «Форвардеры»
                        </p>
                      ) : (
                        <p className="mt-1.5 text-xs text-gray-400">
                          {forwarderAddresses.length > 1
                            ? "Выбранный адрес форвардера"
                            : "Берётся адрес по умолчанию из карточки форвардера"}
                          {selectedForwarderAddress?.recipient
                            ? ` · получатель: ${selectedForwarderAddress.recipient}`
                            : ""}
                        </p>
                      )}
                    </div>
                  ) : null}
                  <div className="sm:col-span-2">
                    <FloatingInput
                      id="directory-comment"
                      label="Комментарий"
                      value={form.comment}
                      onChange={(value) => setForm((current) => ({ ...current, comment: value }))}
                    />
                  </div>
                </>
              ) : (
                <>
                  <div className="sm:col-span-2">
                    <FloatingInput
                      id="directory-comment"
                      label="Комментарий"
                      value={form.comment}
                      onChange={(value) => setForm((current) => ({ ...current, comment: value }))}
                    />
                  </div>
                  <div className="sm:col-span-2 space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="min-w-0">
                        <p className="text-base font-bold text-gray-900">
                          Адреса приёма заказов
                        </p>
                        <p className="mt-0.5 text-xs text-gray-500">
                          Основной адрес подставляется поставщикам по умолчанию
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={openAddressCreate}
                        className="ml-auto h-8 rounded-full border-gray-300"
                      >
                        <Plus className="size-3.5" aria-hidden="true" />
                        Добавить адрес
                      </Button>
                    </div>
                    {form.addresses.length === 0 ? (
                      <p className="rounded-xl border border-dashed border-gray-300 px-3 py-6 text-center text-xs text-gray-500">
                        Адресов пока нет — нажмите «Добавить адрес»
                      </p>
                    ) : (
                      <div className="grid gap-3 sm:grid-cols-2">
                        {form.addresses.map((address, index) => {
                          const fullName =
                            [address.firstName, address.lastName].filter(Boolean).join(" ") ||
                            "Адрес";
                          const streetLine = [address.line1, address.line2]
                            .filter(Boolean)
                            .join(" ");
                          const cityLine = [
                            address.city,
                            [address.state, address.zip].filter(Boolean).join(" "),
                          ]
                            .filter(Boolean)
                            .join(", ");
                          const hours = [
                            address.workDays,
                            [address.workTimeFrom, address.workTimeTo]
                              .filter(Boolean)
                              .join("–"),
                          ]
                            .filter(Boolean)
                            .join(" · ");
                          return (
                            <div
                              key={index}
                              className="overflow-hidden rounded-xl border border-gray-200 dark:border-white/10"
                            >
                              <div className="space-y-1.5 p-4">
                                <p className="text-sm font-bold text-gray-900">{fullName}</p>
                                {streetLine ? (
                                  <p className="text-sm text-gray-700">{streetLine}</p>
                                ) : null}
                                {cityLine ? (
                                  <p className="text-sm text-gray-700">{cityLine}</p>
                                ) : null}
                                {address.phone || hours ? (
                                  <div className="flex flex-wrap gap-x-3 gap-y-1 pt-1 text-xs text-gray-500">
                                    {address.phone ? <span>{address.phone}</span> : null}
                                    {hours ? <span>{hours}</span> : null}
                                  </div>
                                ) : null}
                                {address.isDefault ? (
                                  <div className="pt-1.5">
                                    <span className="inline-flex rounded-full bg-[#FCE8E8] px-2.5 py-1 text-xs font-semibold leading-none text-[#CC0000]">
                                      Основной
                                    </span>
                                  </div>
                                ) : null}
                              </div>
                              <div className="divide-y divide-gray-100 border-t border-gray-100 dark:divide-white/10 dark:border-white/10">
                                {!address.isDefault ? (
                                  <button
                                    type="button"
                                    onClick={() => makeDefaultAddress(index)}
                                    className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm font-semibold text-gray-900 transition-colors hover:bg-gray-50 dark:hover:bg-white/5"
                                  >
                                    <House className="size-4 text-[#CC0000]" aria-hidden="true" />
                                    Сделать основным
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  onClick={() => openAddressEdit(index)}
                                  className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm font-medium text-gray-900 transition-colors hover:bg-gray-50 dark:hover:bg-white/5"
                                >
                                  <Pencil className="size-4 text-gray-500" aria-hidden="true" />
                                  Редактировать
                                </button>
                                <button
                                  type="button"
                                  onClick={() => removeAddress(index)}
                                  className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm font-medium text-gray-900 transition-colors hover:bg-gray-50 dark:hover:bg-white/5"
                                >
                                  <Trash2 className="size-4 text-gray-500" aria-hidden="true" />
                                  Удалить
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </>
              )}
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
              className="rounded-full border-gray-300"
            >
              Отмена
            </Button>
            <Button
              type="submit"
              form="directory-form"
              disabled={saving}
              className="rounded-full bg-[#CC0000] text-white hover:bg-[#A80000]"
            >
              {saving && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
              {dialog?.id ? "Сохранить" : "Добавить"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Модалка добавления/редактирования адреса форвардера */}
      <Dialog
        open={addressEditor !== null}
        onOpenChange={(open) => (!open ? setAddressEditor(null) : null)}
      >
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>
              {addressEditor?.index === -1 ? "Новый адрес" : "Редактирование адреса"}
            </DialogTitle>
            <DialogDescription>
              Адрес приёма заказов форвардера{form.country ? ` в ${form.country}` : ""}
            </DialogDescription>
          </DialogHeader>
          {addressEditor ? (
            <form
              id="forwarder-address-form"
              onSubmit={saveAddressDraft}
              className="grid gap-4"
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="fw-edit-first">Имя *</Label>
                  <Input
                    id="fw-edit-first"
                    value={addressEditor.draft.firstName}
                    onChange={(event) => patchAddressDraft({ firstName: event.target.value })}
                    className="mt-1.5"
                    required
                    autoFocus
                  />
                </div>
                <div>
                  <Label htmlFor="fw-edit-last">Фамилия *</Label>
                  <Input
                    id="fw-edit-last"
                    value={addressEditor.draft.lastName}
                    onChange={(event) => patchAddressDraft({ lastName: event.target.value })}
                    className="mt-1.5"
                    required
                  />
                </div>
              </div>

              <div>
                <Label htmlFor="fw-edit-line1">Адрес, строка 1 *</Label>
                {isUsAddress ? (
                  <UsStreetInput
                    id="fw-edit-line1"
                    value={addressEditor.draft.line1}
                    onChange={(value) => patchAddressDraft({ line1: value })}
                    city={addressEditor.draft.city}
                    state={addressEditor.draft.state}
                    onPick={(suggestion) => {
                      const suggestionState =
                        suggestion.state || suggestion.stateCode
                          ? usStateLabel(suggestion.state, suggestion.stateCode)
                          : "";
                      patchAddressDraft({
                        line1: suggestion.line1,
                        ...(addressEditor.draft.city.trim()
                          ? {}
                          : { city: suggestion.city }),
                        ...(addressEditor.draft.state.trim()
                          ? {}
                          : { state: suggestionState }),
                        ...(addressEditor.draft.zip.trim()
                          ? {}
                          : { zip: suggestion.zip }),
                      });
                    }}
                    required
                  />
                ) : (
                  <Input
                    id="fw-edit-line1"
                    value={addressEditor.draft.line1}
                    onChange={(event) => patchAddressDraft({ line1: event.target.value })}
                    className="mt-1.5"
                    required
                  />
                )}
              </div>

              <div>
                <Label htmlFor="fw-edit-line2">Адрес, строка 2</Label>
                <Input
                  id="fw-edit-line2"
                  value={addressEditor.draft.line2}
                  onChange={(event) => patchAddressDraft({ line2: event.target.value })}
                  className="mt-1.5"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="fw-edit-zip">Индекс *</Label>
                  {isUsAddress ? (
                    <UsZipInput
                      id="fw-edit-zip"
                      value={addressEditor.draft.zip}
                      onChange={(value) => patchAddressDraft({ zip: value })}
                      state={addressEditor.draft.state}
                      city={addressEditor.draft.city}
                      required
                    />
                  ) : (
                    <Input
                      id="fw-edit-zip"
                      value={addressEditor.draft.zip}
                      onChange={(event) => patchAddressDraft({ zip: event.target.value })}
                      className="mt-1.5"
                      required
                    />
                  )}
                </div>
                <div>
                  <Label htmlFor="fw-edit-city">Город *</Label>
                  {isUsAddress ? (
                    <UsCityInput
                      id="fw-edit-city"
                      value={addressEditor.draft.city}
                      onChange={(value) => patchAddressDraft({ city: value })}
                      onPick={(suggestion) =>
                        patchAddressDraft({
                          city: suggestion.name,
                          state: usStateLabel(suggestion.state, suggestion.stateCode),
                          zip: suggestion.zip,
                        })
                      }
                      required
                    />
                  ) : (
                    <Input
                      id="fw-edit-city"
                      value={addressEditor.draft.city}
                      onChange={(event) => patchAddressDraft({ city: event.target.value })}
                      className="mt-1.5"
                      required
                    />
                  )}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="fw-edit-state">Штат / регион *</Label>
                  {isUsAddress ? (
                    <UsStateSelect
                      id="fw-edit-state"
                      value={addressEditor.draft.state}
                      onChange={(value) => patchAddressDraft({ state: value, zip: "" })}
                      required
                    />
                  ) : (
                    <Input
                      id="fw-edit-state"
                      value={addressEditor.draft.state}
                      onChange={(event) => patchAddressDraft({ state: event.target.value })}
                      className="mt-1.5"
                      required
                    />
                  )}
                </div>
                <div>
                  <Label htmlFor="fw-edit-phone">Телефон *</Label>
                  <Input
                    id="fw-edit-phone"
                    value={addressEditor.draft.phone}
                    onChange={(event) => patchAddressDraft({ phone: event.target.value })}
                    className="mt-1.5"
                    required
                  />
                </div>
              </div>

              <div className="grid gap-4">
                <div>
                  <Label>Дни работы</Label>
                  <WeekDayPicker
                    id="fw-edit-work-days"
                    value={addressEditor.draft.workDays}
                    onChange={(value) => patchAddressDraft({ workDays: value })}
                  />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="fw-edit-work-from">Время работы с</Label>
                    <TimeDialPicker
                      id="fw-edit-work-from"
                      value={addressEditor.draft.workTimeFrom}
                      onChange={(value) => patchAddressDraft({ workTimeFrom: value })}
                      defaultTime="09:00"
                      align="start"
                    />
                  </div>
                  <div>
                    <Label htmlFor="fw-edit-work-to">Время работы до</Label>
                    <TimeDialPicker
                      id="fw-edit-work-to"
                      value={addressEditor.draft.workTimeTo}
                      onChange={(value) => patchAddressDraft({ workTimeTo: value })}
                      defaultTime="18:00"
                      align="end"
                    />
                  </div>
                </div>
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-sm text-gray-600">
                <input
                  type="checkbox"
                  checked={addressEditor.draft.isDefault}
                  onChange={(event) => patchAddressDraft({ isDefault: event.target.checked })}
                  className="size-4 accent-[#CC0000]"
                />
                Сделать основным адресом
              </label>
            </form>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setAddressEditor(null)}
              className="rounded-full border-gray-300"
            >
              Отмена
            </Button>
            <Button
              type="submit"
              form="forwarder-address-form"
              className="rounded-full bg-[#CC0000] text-white hover:bg-[#A80000]"
            >
              {addressEditor?.index === -1 ? "Добавить" : "Сохранить"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Подтверждение удаления */}
      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => (!open ? setDeleting(null) : null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Удалить {labels.one} «{deleting?.name}»?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {isSuppliers
                ? "Поставщик исчезнет из выбора при создании заказов. Действие необратимо."
                : "Форвардер пропадёт из выбора у поставщиков. Действие необратимо."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">Отмена</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void confirmDelete()}
              className="rounded-full bg-[#CC0000] text-white hover:bg-[#A80000]"
            >
              Удалить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AdminShell>
  );
}
