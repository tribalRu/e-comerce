"use client";

// Отдельная виртуальная страница админки (в том же окне, единый роут `/`):
//   /?admin=1&edit=new  — создание товара
//   /?admin=1&edit=<id> — редактирование товара
// Форма большая и не помещается в боковую панель: слева — карточки секций
// (основная информация, цена и наличие, метка и коллекции, характеристики
// карточки с двойными единицами, коды площадок, менеджер фотографий),
// справа ( десктоп ) — липкий сайдбар: живой предпросмотр карточки товара на
// витрине, показ в «Хитах продаж» и кнопки Сохранить/Отмена. На мобильных —
// липкая нижняя панель с кнопками. Уход с несохранёнными изменениями —
// с подтверждением (AlertDialog).

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  Circle,
  ExternalLink,
  ImageOff,
  Info,
  Loader2,
  Lock,
  PackageSearch,
  RefreshCw,
  Save,
  Send,
  Pencil,
  Sparkles,
  Trash2,
} from "lucide-react";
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
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import {
  apiErrorMessage,
  isSystemSourceRow,
  MAX_DESCRIPTION_LENGTH,
  MAX_NAME_LENGTH,
  pickVariant,
  type ProductSourceInfo,
} from "@/lib/product-sources";
import type { SpecOptionField as SpecOptionFieldKey } from "@/lib/spec-options";
import { cn } from "@/lib/utils";
import { ProductCard } from "../product-card";
import { Stars } from "../stars";
import { BADGE_LABELS, pluralize } from "../utils";
import { CandidatePhotos } from "./candidate-photos";
import { ImageManager, uid, type ManagedImage } from "./image-manager";
import type { LibraryImage } from "./library-modal";
import { ShowEmptyValuesAlways, VisibleSpecFieldsProvider, useSpecFieldValueVisible, useSpecFieldVisible } from "./spec-visibility";
import { SPEC_OPTION_FIELDS } from "@/lib/spec-options";
import {
  formatImportDate,
  formatOriginalPrice,
  importSourceLabel,
  safeHttpUrl,
  sourceNameLabel,
  sourceVariantLabel,
} from "./import-status";
import { SpecOptionSelect } from "./spec-option-select";
import { SpecOptionsProvider } from "./spec-options-context";
import {
  SPEC_LABELS,
  cmToIn,
  inToCm,
  kgToLbOz,
  lbOzToKg,
  normalizeProductSpecs,
  normalizeSourceCodes,
} from "../types";
import { formFieldsForBrand } from "../types";
import type { CategoryWithCount, CollectionWithCount, ImportDetails, Product, SiteSettings } from "../types";

const BADGE_OPTIONS = [
  { value: "none", label: "Без метки" },
  { value: "hit", label: BADGE_LABELS.hit },
  { value: "new", label: BADGE_LABELS.new },
  { value: "sale", label: BADGE_LABELS.sale },
  { value: "deal", label: BADGE_LABELS.deal },
];

interface ProductEditPageProps {
  /** "new" — создание; число — id редактируемого товара */
  editId: "new" | number;
  categories: CategoryWithCount[];
  /** Коллекции магазина (m:n): товар может входить в несколько */
  collections: CollectionWithCount[];
  /** Вернуться к списку товаров (/?admin=1) */
  onBack: () => void;
  /** Товар сохранён — перечитать список в панели */
  onSaved: () => void;
  /** Open another product (e.g. created from a source variant) */
  onOpenProduct?: (productId: number) => void;
}

interface FormState {
  name: string;
  brand: string;
  categoryId: string;
  price: string;
  oldPrice: string;
  stock: string;
  ageMin: string;
  description: string;
  badge: string;
  featured: boolean;
  /** Полный набор коллекций товара (m:n) */
  collectionIds: number[];
  /** Характеристики карточки (все поля строками/перечислениями для инпутов) */
  specs: SpecsForm;
  /** Коды площадок под плагин авторазнесения (только админка) */
  sourceCodes: SourceCodesForm;
  /** Оригиналы учёта (EN) и признак транспортной коробки */
  sourceName: string;
  brandOriginal: string;
  lineOriginal: string;
  characterOriginal: string;
  shipperAvailable: boolean;
  prepaymentAmount: number;
  /** Можно заказать при отсутствии на складе */
  orderable: boolean;
  /** Ликвидация: распродаётся до обнуления остатков */
  clearance: boolean;
}

/** Характеристики карточки в форме: числа — строками, три-стейты —
 *  "unknown" | "yes" | "no", списки — через запятую, «Особенности» — построчно */
interface SpecsForm {
  dollType: string;
  productLine: string;
  license: string;
  character: string;
  characterGroup: string;
  theme: string;
  material: string;
  hairColor: string;
  hairLength: string;
  hairType: string;
  hairMaterial: string;
  eyelashes: string;
  sculpt: string;
  bodyType: string;
  fashion: string;
  accessories: string;
  editionSize: string;
  eyeColor: string;
  skinTone: string;
  ageMax: string;
  ageGroups: string;
  chokingHazard: string;
  pieces: string;
  articulation: string;
  batteriesRequired: string;
  batteryType: string;
  collectible: string;
  /** Этап 9: год выпуска (строка — как в инпутах), страна, серия */
  releaseYear: string;
  countryOfOrigin: string;
  series: string;
  activity: string;
  occasion: string;
  packaging: string;
  warranty: string;
  highlights: string;
  heightIn: string;
  widthIn: string;
  depthIn: string;
  heightCm: string;
  widthCm: string;
  depthCm: string;
  weightLb: string;
  weightOz: string;
  weightKg: string;
}

const EMPTY_SPECS_FORM: SpecsForm = {
  dollType: "",
  productLine: "",
  license: "",
  character: "",
  characterGroup: "",
  theme: "",
  material: "",
  hairColor: "",
  hairLength: "",
  hairType: "",
  hairMaterial: "",
  eyelashes: "",
  sculpt: "",
  bodyType: "",
  fashion: "",
  accessories: "",
  editionSize: "",
  eyeColor: "",
  skinTone: "",
  ageMax: "",
  ageGroups: "",
  chokingHazard: "unknown",
  pieces: "",
  articulation: "",
  batteriesRequired: "unknown",
  batteryType: "",
  collectible: "unknown",
  releaseYear: "",
  countryOfOrigin: "",
  series: "",
  activity: "",
  occasion: "",
  packaging: "",
  warranty: "",
  highlights: "",
  heightIn: "",
  widthIn: "",
  depthIn: "",
  heightCm: "",
  widthCm: "",
  depthCm: "",
  weightLb: "",
  weightOz: "",
  weightKg: "",
};

interface SourceCodesForm {
  amazon: string;
  target: string;
  walmart: string;
  mattel: string;
  upc: string;
  sku: string;
}

const EMPTY_SOURCE_CODES_FORM: SourceCodesForm = {
  amazon: "",
  target: "",
  walmart: "",
  mattel: "",
  upc: "",
  sku: "",
};

const EMPTY_FORM: FormState = {
  name: "",
  brand: "Zetashop",
  categoryId: "",
  price: "",
  oldPrice: "",
  stock: "25",
  ageMin: "3",
  description: "",
  badge: "none",
  featured: false,
  collectionIds: [],
  specs: EMPTY_SPECS_FORM,
  sourceCodes: EMPTY_SOURCE_CODES_FORM,
  sourceName: "",
  brandOriginal: "",
  lineOriginal: "",
  characterOriginal: "",
  shipperAvailable: false,
  prepaymentAmount: 0,
  orderable: false,
  clearance: false,
};

/** Подпись статуса товара в блоке «Импорт» */
function productStatusLabel(status: string): string {
  if (status === "draft") return "Черновик";
  if (status === "published") return "Опубликован";
  return status;
}

/** Статусы строки источника (ProductSource.status) */
const SOURCE_STATUS_LABELS: Record<string, string> = {
  pending: "Не собран",
  ok: "Собрано",
  error: "Ошибка",
};

/**
 * Переключатель «Источник:» под полем карточки. Вариант — строка источника
 * с непустым нужным полем; выбор подставляет значение варианта в форму.
 * Текущий вариант — тот, чей текст уже в поле, иначе лучший по приоритету.
 */
function SourceFieldSelect({
  field,
  sources,
  value,
  onChange,
  disabled,
}: {
  field: "name" | "description";
  sources: ProductSourceInfo[];
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const variants = sources.filter((source) => source[field]?.trim());
  if (variants.length === 0) return null;

  // Вариант, чей текст уже в поле, — «сейчас в карточке». Если такого нет
  // (поле правлено вручную), показываем лучший вариант по приоритету.
  const matched = variants.find((source) => (source[field] ?? "") === value);
  const currentId = matched?.id ?? pickVariant(sources, field)?.sourceId ?? variants[0].id;

  return (
    <div className="mt-1.5 flex items-center gap-2">
      <Label htmlFor={`pe-${field}-source`} className="shrink-0 text-xs text-gray-500">
        Источник:
      </Label>
      <Select
        value={String(currentId)}
        onValueChange={(next) => {
          const source = variants.find((item) => String(item.id) === next);
          if (source) onChange(source[field] ?? "");
        }}
        disabled={disabled}
      >
        <SelectTrigger id={`pe-${field}-source`} size="sm" className="w-full">
          <SelectValue placeholder="Выберите источник" />
        </SelectTrigger>
        <SelectContent>
          {variants.map((source) => (
            <SelectItem key={source.id} value={String(source.id)}>
              {sourceVariantLabel(source)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

interface PublishCheck {
  field: string;
  message: string;
}

/** Пауза, прерываемая AbortController (для опроса refresh) */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/** Целое из строки с зажимом в диапазон (некорректное → fallback) */
function toInt(value: string, fallback: number, min: number, max: number): number {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

/** Дробное число из строки: «12,5» → 12.5; пустое/некорректное → null */
function toNumber(value: string): number | null {
  if (value.trim() === "") return null;
  const parsed = Number(value.replace(",", "."));
  return Number.isFinite(parsed) ? parsed : null;
}

/** Число в строку для инпута (null → пустая строка) */
function numText(value: number | null): string {
  return value == null ? "" : String(value);
}

/** Заполнено ли значение характеристики (для мягких предупреждений публикации) */
function isFilledValue(value: unknown): boolean {
  if (typeof value === "boolean") return true;
  if (typeof value === "number") return value > 0;
  if (typeof value === "string") return value.trim() !== "";
  if (Array.isArray(value)) return value.length > 0;
  return value !== null && value !== undefined;
}

/** Пункт чек-листа публикации; advisory — мягкое предупреждение (не блокирует) */
interface ChecklistItem {
  key: string;
  label: string;
  ok: boolean;
  advisory?: boolean;
}

/** Tri-state boolean → значение селекта в форме */
function triValue(value: boolean | null): string {
  return value == null ? "unknown" : value ? "yes" : "no";
}

/** Варианты три-стейт селекта «Да/Нет» */
const TRI_OPTIONS = [
  { value: "unknown", label: "Не указано" },
  { value: "yes", label: "Да" },
  { value: "no", label: "Нет" },
];

/** Поле характеристики в админке: подпись + инпут (текст или число) */
function SpecField({
  id,
  label,
  value,
  onChange,
  placeholder,
  maxLength,
  numeric,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  maxLength?: number;
  numeric?: boolean;
}) {
  // Поле скрыто шаблоном бренда (spec-visibility)
  const visible = useSpecFieldVisible(id);
  const valueVisible = useSpecFieldValueVisible(value);
  if (!visible || !valueVisible) return null;
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="mt-1.5"
        maxLength={maxLength}
        inputMode={numeric ? "decimal" : undefined}
      />
    </div>
  );
}

/** Список значений из строки формы («Мода, Дом» → ["Мода", "Дом"]) */
function splitSpecList(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

/** Одиночная характеристика со справочником значений */
function SpecOptionField({
  id,
  label,
  field,
  value,
  onChange,
  parentValue,
}: {
  id: string;
  label: string;
  field: SpecOptionFieldKey;
  value: string;
  onChange: (value: string) => void;
  parentValue?: string;
}) {
  // Поле скрыто шаблоном бренда (spec-visibility)
  const visible = useSpecFieldVisible(id);
  const valueVisible = useSpecFieldValueVisible(value);
  if (!visible || !valueVisible) return null;
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <SpecOptionSelect
        id={id}
        field={field}
        // Мульти-поля (meta.multi) хранятся строкой через запятую
      values={
        SPEC_OPTION_FIELDS[field].multi
          ? value.split(",").map((part) => part.trim()).filter(Boolean)
          : value
            ? [value]
            : []
      }
        onChange={(values) =>
        onChange(SPEC_OPTION_FIELDS[field].multi ? values.join(", ") : (values[0] ?? ""))
      }
        parentValue={parentValue}
      />
    </div>
  );
}

/** Характеристика-список со справочником значений (несколько выбранных) */
function SpecOptionListField({
  id,
  label,
  field,
  value,
  onChange,
}: {
  id: string;
  label: string;
  field: SpecOptionFieldKey;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <SpecOptionSelect
        id={id}
        field={field}
        values={splitSpecList(value)}
        onChange={(values) => onChange(values.join(", "))}
      />
    </div>
  );
}

/** Селект три-стейта «Не указано / Да / Нет» для характеристик */
function TriField({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} className="mt-1.5 w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {TRI_OPTIONS.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/** Подзаголовок группы характеристик внутри карточки */
function SpecGroupTitle({ children }: { children: string }) {
  return (
    <p className="text-xs font-bold uppercase tracking-wide text-gray-400">{children}</p>
  );
}

/** «N из M» по вложенным полям: элементы с value-строкой считаются полями. */
function countSpecValues(children: ReactNode): string {
  let filled = 0;
  let total = 0;
  const walk = (node: ReactNode): void => {
    if (node === null || node === undefined || typeof node === "boolean") return;
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (typeof node !== "object") return;
    const props = (node as { props?: { value?: unknown; children?: ReactNode } }).props;
    if (!props) return;
    if (typeof props.value === "string") {
      total += 1;
      if (props.value.trim()) filled += 1;
    }
    if (props.children) walk(props.children);
  };
  walk(children);
  return `${filled} из ${total}`;
}

/** Сворачиваемая группа характеристик со счётчиком заполненности. */
function SpecGroup({
  title,
  children,
  defaultOpen = true,
  alwaysShowEmpty = false,
}: {
  title: string;
  children: ReactNode;
  defaultOpen?: boolean;
  /** Показывать пустые поля даже при глобальном скрытии (габариты) */
  alwaysShowEmpty?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const content = alwaysShowEmpty ? <ShowEmptyValuesAlways>{children}</ShowEmptyValuesAlways> : children;
  return (
    <div className="rounded-xl border border-gray-200">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
      >
        <span className="text-xs font-bold uppercase tracking-wide text-gray-400">{title}</span>
        <span className="flex items-center gap-2 text-xs text-gray-400">
          {countSpecValues(children)}
          <span aria-hidden="true">{open ? "▾" : "▸"}</span>
        </span>
      </button>
      {open ? <div className="px-4 pb-4">{content}</div> : null}
    </div>
  );
}

export function ProductEditPage(props: ProductEditPageProps) {
  return (
    <SpecOptionsProvider>
      <ProductEditPageContent {...props} />
    </SpecOptionsProvider>
  );
}

function ProductEditPageContent({
  editId,
  categories,
  collections,
  onBack,
  onSaved,
  onOpenProduct,
}: ProductEditPageProps) {
  const { toast } = useToast();
  const isNew = editId === "new";
  // Пустые поля характеристик: при создании товара показываем все
  const [showEmptySpecs, setShowEmptySpecs] = useState(false);

  const [loading, setLoading] = useState(!isNew);
  const [notFound, setNotFound] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  // Рейтинг и число отзывов вручную не редактируются: они будут
  // рассчитываться автоматически из реальных отзывов покупателей
  const [autoStats, setAutoStats] = useState({ rating: 0, reviewsCount: 0 });
  const [images, setImages] = useState<ManagedImage[]>([]);
  const [library, setLibrary] = useState<LibraryImage[]>([]);
  /** Настройки сайта: шаблоны формы товара по бренду */
  const [siteSettings, setSiteSettings] = useState<SiteSettings | null>(null);
  const [slug, setSlug] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  // Импорт и публикация
  const [productStatus, setProductStatus] = useState("published");
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [sourceSite, setSourceSite] = useState<string | null>(null);
  const [originalPrice, setOriginalPrice] = useState<number | null>(null);
  const [originalCurrency, setOriginalCurrency] = useState<string | null>(null);
  const [lastScrapedAt, setLastScrapedAt] = useState<string | null>(null);
  // Сохранённый товар — источник чек-листа публикации (не текущая форма)
  const [savedProduct, setSavedProduct] = useState<Product | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [publishChecks, setPublishChecks] = useState<PublishCheck[]>([]);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [translating, setTranslating] = useState(false);
  // Ссылки на товар (варианты источников): список, добавление, сбор
  const [sources, setSources] = useState<ProductSourceInfo[]>([]);
  const [newSourceUrl, setNewSourceUrl] = useState("");
  const [addingSource, setAddingSource] = useState(false);
  const [collecting, setCollecting] = useState(false);
  const [collectProgress, setCollectProgress] = useState<{ done: number; total: number } | null>(
    null,
  );
  const [removingSourceId, setRemovingSourceId] = useState<number | null>(null);
  const [creatingProductFromId, setCreatingProductFromId] = useState<number | null>(null);
  const refreshAbortRef = useRef<AbortController | null>(null);

  // Применяет ответ API к форме и к сохранённому снимку товара (чек-лист,
  // блок «Импорт»). Служебные поля импорта только читаются — форма их не шлёт.
  const applyProduct = useCallback((data: Product) => {
    const specs = normalizeProductSpecs(data.specs);
    setForm({
      name: data.name,
      brand: data.brand,
      categoryId: String(data.categoryId),
      price: String(data.price),
      oldPrice: data.oldPrice != null ? String(data.oldPrice) : "",
      stock: String(data.stock),
      ageMin: String(data.ageMin),
      description: data.description,
      badge: data.badge ?? "none",
      featured: data.featured,
      sourceName: data.sourceName ?? "",
      brandOriginal: data.brandOriginal ?? "",
      lineOriginal: data.lineOriginal ?? "",
      characterOriginal: data.characterOriginal ?? "",
      shipperAvailable: data.shipperAvailable ?? false,
      prepaymentAmount: data.prepaymentAmount ?? 0,
      orderable: data.orderable ?? false,
      clearance: data.clearance ?? false,
      collectionIds: (data.collections ?? []).map((collection) => collection.id),
      specs: {
        dollType: specs.dollType,
        productLine: specs.productLine,
        license: specs.license,
        character: specs.character,
        characterGroup: specs.characterGroup,
        theme: specs.theme.join(", "),
        material: specs.material,
        hairColor: specs.hairColor,
        hairLength: specs.hairLength,
        hairType: specs.hairType,
        eyeColor: specs.eyeColor,
        skinTone: specs.skinTone,
        hairMaterial: specs.hairMaterial,
        eyelashes: specs.eyelashes,
        sculpt: specs.sculpt,
        bodyType: specs.bodyType,
        fashion: specs.fashion,
        accessories: specs.accessories,
        editionSize: numText(specs.editionSize),
        ageMax: numText(specs.ageMaxYears),
        ageGroups: specs.ageGroups.join(", "),
        chokingHazard: triValue(specs.chokingHazard),
        pieces: numText(specs.pieces),
        articulation: specs.articulation,
        batteriesRequired: triValue(specs.batteriesRequired),
        batteryType: specs.batteryType,
        collectible: triValue(specs.collectible),
        releaseYear: specs.releaseYear == null ? "" : String(specs.releaseYear),
        countryOfOrigin: specs.countryOfOrigin,
        series: specs.series,
        activity: specs.activity,
        occasion: specs.occasion.join(", "),
        packaging: specs.packaging,
        warranty: specs.warranty,
        highlights: specs.highlights.join("\n"),
        heightIn: numText(specs.dimensions.heightIn),
        widthIn: numText(specs.dimensions.widthIn),
        depthIn: numText(specs.dimensions.depthIn),
        heightCm: numText(specs.dimensions.heightCm),
        widthCm: numText(specs.dimensions.widthCm),
        depthCm: numText(specs.dimensions.depthCm),
        weightLb: numText(specs.weightLb),
        weightOz: numText(specs.weightOz),
        weightKg: numText(specs.weightKg),
      },
      sourceCodes: normalizeSourceCodes(data.sourceCodes),
    });
    setAutoStats({ rating: data.rating, reviewsCount: data.reviewsCount });
    setImages(
      (data.images ?? []).map((image) => ({
        key: uid(),
        url: image.url,
        preview: image.url,
        isMain: image.isMain,
        isHover: image.isHover ?? false,
      })),
    );
    setSlug(data.slug);
    setSavedProduct(data);
    setProductStatus(data.status ?? "published");
    setSourceUrl(data.sourceUrl ?? null);
    setSourceSite(data.sourceSite ?? null);
    setOriginalPrice(data.originalPrice ?? null);
    setOriginalCurrency(data.originalCurrency ?? null);
    setLastScrapedAt(data.lastScrapedAt ?? null);
    setSources(data.sources ?? []);
    setDirty(false);
  }, []);

  const loadProduct = useCallback(
    async (signal?: AbortSignal): Promise<Product> => {
      const response = await fetch(`/api/products/${editId}?includeDrafts=1`, {
        signal,
        cache: "no-store",
      });
      if (!response.ok) throw new Error("not found");
      const data = (await response.json()) as Product;
      applyProduct(data);
      return data;
    },
    [editId, applyProduct],
  );

  // Перезагрузка карточки после действия: обрыв сети показываем тостом —
  // иначе админ не видит результат (новая ссылка, собранные данные) и
  // повторяет действие, которое сервер уже выполнил.
  const reloadProduct = async () => {
    try {
      await loadProduct();
    } catch {
      toast({
        title: "Не удалось обновить карточку",
        description: "Сервер недоступен — попутно обновите страницу",
        variant: "destructive",
      });
    }
  };

  // Товар для редактирования: грузим с полным набором фотографий.
  // Компонент монтируется заново на каждый editId (key в AdminPanel),
  // поэтому состояние loading/notFound не нужно сбрасывать внутри эффекта.
  useEffect(() => {
    if (isNew) return;
    const controller = new AbortController();
    loadProduct(controller.signal)
      .catch(() => {
        if (!controller.signal.aborted) setNotFound(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [isNew, loadProduct]);

  // Останавливаем опрос refresh при уходе со страницы
  useEffect(() => {
    return () => refreshAbortRef.current?.abort();
  }, []);

  // Библиотека фото магазина (перечитывается после удаления файлов)
  const reloadLibrary = useCallback(() => {
    fetch("/api/images?meta=1")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: { images: LibraryImage[] }) => setLibrary(data.images))
      .catch(() => {});
  }, []);

  useEffect(() => {
    reloadLibrary();
  }, [reloadLibrary]);

  // Шаблоны формы: какие поля показывать для бренда товара
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/settings", { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: SiteSettings) => setSiteSettings(data))
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const visibleSpecFields = useMemo(
    () => formFieldsForBrand(siteSettings, form.brand),
    [siteSettings, form.brand],
  );

  const set = useCallback(<K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
  }, []);

  // Поле характеристики: правка одной строки specs в форме
  const setSpec = useCallback(<K extends keyof SpecsForm>(key: K, value: SpecsForm[K]) => {
    setForm((prev) => ({ ...prev, specs: { ...prev.specs, [key]: value } }));
    setDirty(true);
  }, []);

  // Поле кода площадки
  const setCode = useCallback(<K extends keyof SourceCodesForm>(key: K, value: string) => {
    setForm((prev) => ({ ...prev, sourceCodes: { ...prev.sourceCodes, [key]: value } }));
    setDirty(true);
  }, []);

  // Габариты с живой конверсией: правка дюймов пересчитывает сантиметры и
  // наоборот. Имперские поля каноничны: очистка дюймов очищает и сантиметры
  const setDimension = useCallback(
    (axis: "height" | "width" | "depth", unit: "in" | "cm", value: string) => {
      setForm((prev) => {
        const specs = { ...prev.specs };
        if (unit === "in") {
          specs[`${axis}In`] = value;
          const parsed = toNumber(value);
          if (parsed != null) {
            specs[`${axis}Cm`] = String(inToCm(parsed));
          } else {
            specs[`${axis}Cm`] = "";
          }
        } else {
          specs[`${axis}Cm`] = value;
          const parsed = toNumber(value);
          if (parsed != null) {
            specs[`${axis}In`] = String(cmToIn(parsed));
          }
        }
        return { ...prev, specs };
      });
      setDirty(true);
    },
    [],
  );

  // Вес с живой конверсией: правка фунтов/унций пересчитывает килограммы,
  // правка килограммов — фунты и унции. Очистка имперских полей очищает кг
  const setWeight = useCallback(
    (field: "weightLb" | "weightOz" | "weightKg", value: string) => {
      setForm((prev) => {
        const specs = { ...prev.specs, [field]: value };
        if (field === "weightKg") {
          const kilograms = toNumber(value);
          if (kilograms != null) {
            const { lb, oz } = kgToLbOz(kilograms);
            specs.weightLb = String(lb);
            specs.weightOz = String(oz);
          }
          // Очистка кг не трогает имперские поля — они каноничны
        } else {
          const lbText = specs.weightLb.trim();
          const ozText = specs.weightOz.trim();
          if (lbText === "" && ozText === "") {
            specs.weightKg = "";
          } else {
            const lb = toNumber(lbText);
            const oz = toNumber(ozText);
            if (lb != null || oz != null) {
              specs.weightKg = String(lbOzToKg(lb ?? 0, oz ?? 0));
            }
          }
        }
        return { ...prev, specs };
      });
      setDirty(true);
    },
    [],
  );

  // Изменения менеджера фотографий помечают форму «грязной»
  const updateImages = useCallback((action: React.SetStateAction<ManagedImage[]>) => {
    setImages(action);
    setDirty(true);
  }, []);

  const requestBack = useCallback(() => {
    if (dirty) {
      setConfirmLeave(true);
    } else {
      onBack();
    }
  }, [dirty, onBack]);

  const handleSave = async () => {
    const isDraft = productStatus === "draft";
    const name = form.name.trim();
    const description = form.description.trim();
    const price = Number(form.price.replace(",", "."));
    const categoryId = Number.parseInt(form.categoryId, 10);
    const oldPriceRaw = form.oldPrice.trim();

    if (!name) {
      toast({ title: "Введите название", description: "Оно видно в каталоге и на странице товара" });
      return;
    }
    if (!description && !isDraft) {
      toast({ title: "Добавьте описание", description: "Описание показывается в «Об этом товаре»" });
      return;
    }
    if (!Number.isFinite(price) || (isDraft ? price < 0 : price < 1)) {
      toast({
        title: isDraft ? "Проверьте цену" : "Укажите цену",
        description: isDraft
          ? "У черновика цена может быть 0 — целое число в рублях"
          : "Цена — целое число в рублях",
      });
      return;
    }
    if (!Number.isInteger(categoryId) || categoryId < 1) {
      toast({ title: "Выберите категорию" });
      return;
    }
    if (images.length === 0 && !isDraft) {
      toast({
        title: "Добавьте хотя бы одно фото",
        description: "Загрузите с компьютера или выберите из библиотеки магазина",
      });
      return;
    }
    if (images.some((image) => image.url === null)) {
      toast({ title: "Дождитесь окончания загрузки фото" });
      return;
    }

    let oldPrice: number | null = null;
    if (oldPriceRaw !== "") {
      const parsed = Number(oldPriceRaw.replace(",", "."));
      if (!Number.isFinite(parsed) || parsed <= price) {
        toast({
          title: "Проверьте старую цену",
          description: "Она должна быть больше текущей — или оставьте поле пустым",
        });
        return;
      }
      oldPrice = Math.round(parsed);
    }

    // Характеристики карточки: собираем объект из заполненных полей формы.
    // Сервер пересчитает метрические габариты/вес из имперских, пустой объект
    // очистит характеристики
    const specsPayload: Record<string, unknown> = {};
    const pushText = (key: string, value: string) => {
      const trimmed = value.trim();
      if (trimmed) specsPayload[key] = trimmed;
    };
    const pushList = (key: string, value: string, separator: string) => {
      const list = value
        .split(separator)
        .map((item) => item.trim())
        .filter(Boolean);
      if (list.length > 0) specsPayload[key] = list;
    };
    const pushNumber = (key: string, value: string) => {
      const parsed = toNumber(value);
      if (parsed != null) specsPayload[key] = parsed;
    };
    const pushTri = (key: string, value: string) => {
      if (value === "yes") specsPayload[key] = true;
      if (value === "no") specsPayload[key] = false;
    };
    pushText("dollType", form.specs.dollType);
    pushText("productLine", form.specs.productLine);
    pushText("license", form.specs.license);
    pushText("character", form.specs.character);
    pushText("characterGroup", form.specs.characterGroup);
    pushList("theme", form.specs.theme, ",");
    pushText("material", form.specs.material);
    pushText("hairColor", form.specs.hairColor);
    pushText("hairLength", form.specs.hairLength);
    pushText("hairType", form.specs.hairType);
    pushText("eyeColor", form.specs.eyeColor);
    pushText("skinTone", form.specs.skinTone);
    pushText("hairMaterial", form.specs.hairMaterial);
    pushText("eyelashes", form.specs.eyelashes);
    pushText("sculpt", form.specs.sculpt);
    pushText("bodyType", form.specs.bodyType);
    pushText("fashion", form.specs.fashion);
    pushText("accessories", form.specs.accessories);
    pushNumber("editionSize", form.specs.editionSize);
    pushNumber("ageMaxYears", form.specs.ageMax);
    pushList("ageGroups", form.specs.ageGroups, ",");
    pushTri("chokingHazard", form.specs.chokingHazard);
    pushNumber("pieces", form.specs.pieces);
    pushText("articulation", form.specs.articulation);
    pushTri("batteriesRequired", form.specs.batteriesRequired);
    pushText("batteryType", form.specs.batteryType);
    pushTri("collectible", form.specs.collectible);
    pushNumber("releaseYear", form.specs.releaseYear);
    pushText("countryOfOrigin", form.specs.countryOfOrigin);
    pushText("series", form.specs.series);
    pushText("activity", form.specs.activity);
    pushList("occasion", form.specs.occasion, ",");
    pushText("packaging", form.specs.packaging);
    pushText("warranty", form.specs.warranty);
    pushList("highlights", form.specs.highlights, "\n");

    const dimensions: Record<string, number> = {};
    for (const axis of ["height", "width", "depth"] as const) {
      // Имперские поля каноничны: если заполнены, метрические не передаём —
      // сервер пересчитает их сам
      const inches = toNumber(form.specs[`${axis}In`]);
      const centimeters = toNumber(form.specs[`${axis}Cm`]);
      if (inches != null) {
        dimensions[`${axis}In`] = inches;
      } else if (centimeters != null) {
        dimensions[`${axis}Cm`] = centimeters;
      }
    }
    if (Object.keys(dimensions).length > 0) {
      specsPayload.dimensions = dimensions;
    }
    pushNumber("weightLb", form.specs.weightLb);
    pushNumber("weightOz", form.specs.weightOz);
    pushNumber("weightKg", form.specs.weightKg);

    // Коды площадок (пустые строки сервер пропускает — поле останется пустым)
    const sourceCodesPayload = {
      amazon: form.sourceCodes.amazon.trim(),
      target: form.sourceCodes.target.trim(),
      walmart: form.sourceCodes.walmart.trim(),
      mattel: form.sourceCodes.mattel.trim(),
      upc: form.sourceCodes.upc.trim(),
      sku: form.sourceCodes.sku.trim(),
    };

    const payload = {
      name,
      brand: form.brand.trim() || "Zetashop",
      categoryId,
      price: Math.round(price),
      oldPrice,
      stock: toInt(form.stock, 25, 0, 100_000),
      ageMin: toInt(form.ageMin, 3, 0, 18),
      // rating и reviewsCount не отправляются: рассчитываются автоматически
      // из реальных отзывов покупателей (система отзывов)
      description,
      badge: form.badge === "none" ? null : form.badge,
      featured: form.featured,
      images: images.map((image) => ({ url: image.url as string, isMain: image.isMain, isHover: image.isHover ?? false })),
      // Полный набор коллекций (m:n); PUT заменяет его целиком
      collectionIds: form.collectionIds,
      specs: specsPayload,
      sourceCodes: sourceCodesPayload,
      // Оригиналы учёта и шиппер: витрина их не показывает
      sourceName: form.sourceName.trim(),
      brandOriginal: form.brandOriginal.trim(),
      lineOriginal: form.lineOriginal.trim(),
      characterOriginal: form.characterOriginal.trim(),
      shipperAvailable: form.shipperAvailable,
      prepaymentAmount: form.prepaymentAmount,
      orderable: form.orderable,
      clearance: form.clearance,
    };

    setSaving(true);
    try {
      const res = await fetch(isNew ? "/api/products" : `/api/products/${editId}`, {
        method: isNew ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const saved = (await res.json().catch(() => null)) as { id?: number } | null;
        setDirty(false);
        setPublishChecks([]);
        toast({
          title: isNew ? "Товар создан" : "Товар сохранён",
          description: name,
        });
        onSaved();
        // Из редактора не выходим: после правки остаёмся (можно публиковать),
        // после создания открываем сохранённый товар.
        if (!isNew) {
          await loadProduct();
        } else if (typeof saved?.id === "number" && onOpenProduct) {
          onOpenProduct(saved.id);
        } else {
          onBack();
        }
      } else {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        toast({
          title: "Не удалось сохранить",
          description: data?.error ?? "Проверьте поля и попробуйте ещё раз",
          variant: "destructive",
        });
      }
    } catch {
      toast({
        title: "Не удалось сохранить",
        description: "Сервер недоступен — попробуйте ещё раз",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  // ---------- Публикация черновика ----------

  const handlePublish = async () => {
    setConfirmPublish(false);
    if (dirty || publishing) return;
    setPublishing(true);
    setPublishChecks([]);

    try {
      const response = await fetch(`/api/products/${editId}/publish`, { method: "POST" });
      const data = (await response.json().catch(() => null)) as
        | {
            alreadyPublished?: boolean;
            warnings?: PublishCheck[];
            error?: { message?: string; checks?: PublishCheck[] };
          }
        | null;

      if (response.status === 422) {
        const checks = Array.isArray(data?.error?.checks) ? data.error.checks : [];
        setPublishChecks(checks);
        toast({
          title: "Товар не готов к публикации",
          description:
            checks.length > 0
              ? "Исправьте пункты чек-листа под кнопкой «Опубликовать»"
              : (data?.error?.message ?? "Проверьте карточку товара"),
          variant: "destructive",
        });
        return;
      }

      if (!response.ok) {
        toast({
          title: "Не удалось опубликовать",
          description: data?.error?.message ?? "Попробуйте ещё раз",
          variant: "destructive",
        });
        return;
      }

      const warnings = Array.isArray(data?.warnings)
        ? data.warnings.map((warning) => warning.message).filter(Boolean)
        : [];
      setProductStatus("published");
      toast({
        title: data?.alreadyPublished ? "Товар уже опубликован" : "Товар опубликован",
        description: warnings.length > 0 ? warnings.join("; ") : "Теперь он виден на витрине",
      });
      // Товар уже опубликован: сбой перечитывания не отменяет результат
      await loadProduct().catch(() => {});
      onSaved();
    } catch {
      toast({
        title: "Не удалось опубликовать",
        description: "Сервер недоступен — попробуйте ещё раз",
        variant: "destructive",
      });
    } finally {
      setPublishing(false);
    }
  };

  // ---------- Обновление данных из источника ----------

  // Перевод карточки (этап 9): EN-оригинал → RU через importer. Оригинал
  // (sourceName/sourceDescription/brandOriginal) остаётся в базе неизменным.
  const handleTranslate = async () => {
    if (dirty || translating || !savedProduct?.sourceName) return;

    setTranslating(true);
    try {
      const response = await fetch(`/api/products/${editId}/translate`, {
        method: "POST",
      });
      const data = (await response.json().catch(() => null)) as
        | { translated?: boolean; provider?: string; warnings?: string[]; reason?: string; error?: { message?: string } }
        | null;

      if (!response.ok) {
        toast({
          title: "Не удалось перевести карточку",
          description: data?.error?.message ?? "Попробуйте ещё раз",
          variant: "destructive",
        });
        return;
      }

      if (!data?.translated) {
        toast({
          title: "Перевод недоступен",
          description: data?.reason ?? "Переводчики не настроены",
        });
        return;
      }

      const warnings = data.warnings ?? [];
      toast({
        title: "Карточка переведена",
        description:
          warnings.length > 0
            ? `Провайдер: ${data.provider}. Проверьте значения с пометкой (их: ${warnings.length})`
            : `Провайдер: ${data.provider}`,
      });
      await loadProduct().catch(() => {});
      onSaved();
    } catch {
      toast({
        title: "Не удалось перевести карточку",
        description: "Сервер недоступен — попробуйте ещё раз",
        variant: "destructive",
      });
    } finally {
      setTranslating(false);
    }
  };

  // ---------- Ссылки на товар (варианты источников) ----------

  // Собираемые источники: все строки, кроме варианта перевода (у него нет ссылки)
  const collectableSources = useMemo(
    () => sources.filter((source) => source.source !== "translation"),
    [sources],
  );

  // Добавить ссылку на источник: источник определяет сервер по домену.
  const handleAddSource = async () => {
    if (dirty || addingSource || newSourceUrl.trim() === "") return;

    setAddingSource(true);
    try {
      const response = await fetch(`/api/products/${editId}/sources`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: newSourceUrl.trim() }),
      });
      if (!response.ok) {
        toast({
          title: "Не удалось добавить ссылку",
          description: await apiErrorMessage(response),
          variant: "destructive",
        });
        return;
      }
      setNewSourceUrl("");
      await reloadProduct();
    } catch {
      toast({
        title: "Не удалось добавить ссылку",
        description: "Сервер недоступен — попробуйте ещё раз",
        variant: "destructive",
      });
    } finally {
      setAddingSource(false);
    }
  };

  // Убрать ссылку на источник (ссылку импорта удалить нельзя — сервер откажет).
  // Черновик-товар из варианта источника (кукла линейки продаётся отдельно).
  const handleCreateProductFromSource = async (source: ProductSourceInfo) => {
    if (dirty || creatingProductFromId !== null) return;

    setCreatingProductFromId(source.id);
    try {
      const response = await fetch(
        `/api/products/${editId}/sources/${source.id}/create-product`,
        { method: "POST" },
      );
      const body = (await response.json().catch(() => null)) as
        | { productId?: number; existed?: boolean; error?: { message?: string } | string }
        | null;
      if (!response.ok || typeof body?.productId !== "number") {
        const message =
          typeof body?.error === "string" ? body.error : body?.error?.message;
        toast({
          title: "Не удалось создать товар",
          description: message ?? "Попробуйте ещё раз",
          variant: "destructive",
        });
        return;
      }

      toast({
        title: body.existed ? "Товар уже существует" : "Черновик создан",
        description: body.existed
          ? "Открыт товар, созданный из этого источника ранее"
          : "Открыт новый черновик с именем и фото варианта",
      });
      if (onOpenProduct) {
        onOpenProduct(body.productId);
      } else {
        window.location.href = `/?admin=1&edit=${body.productId}`;
      }
    } catch {
      toast({
        title: "Не удалось создать товар",
        description: "Сервер недоступен — попробуйте ещё раз",
        variant: "destructive",
      });
    } finally {
      setCreatingProductFromId(null);
    }
  };

  const handleRemoveSource = async (source: ProductSourceInfo) => {
    if (dirty || removingSourceId !== null) return;

    setRemovingSourceId(source.id);
    try {
      const response = await fetch(`/api/products/${editId}/sources/${source.id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        toast({
          title: "Не удалось убрать ссылку",
          description: await apiErrorMessage(response),
          variant: "destructive",
        });
        return;
      }
      await reloadProduct();
    } catch {
      toast({
        title: "Не удалось убрать ссылку",
        description: "Сервер недоступен — попробуйте ещё раз",
        variant: "destructive",
      });
    } finally {
      setRemovingSourceId(null);
    }
  };

  // Собрать карточку: по очереди собираем все источники, кроме варианта
  // перевода (у него нет ссылки). Ошибка одного источника не прерывает сбор.
  const handleCollect = async () => {
    if (collecting || collectableSources.length === 0) return;

    setCollecting(true);
    setCollectProgress({ done: 0, total: collectableSources.length });
    try {
      for (const [index, source] of collectableSources.entries()) {
        try {
          const response = await fetch(`/api/products/${editId}/sources/assemble`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ sourceId: source.id }),
          });
          if (!response.ok) {
            toast({
              title: `Источник ${source.source}: сбор не удался`,
              description: await apiErrorMessage(response),
              variant: "destructive",
            });
          }
        } catch {
          // Сбой сети на одном источнике не отменяет сбор остальных.
          toast({
            title: `Источник ${source.source}: сбор не удался`,
            description: "Сервер недоступен — попробуйте ещё раз",
            variant: "destructive",
          });
        }
        setCollectProgress({ done: index + 1, total: collectableSources.length });
      }
      await reloadProduct();
      onSaved();
    } catch {
      toast({
        title: "Не удалось собрать карточку",
        description: "Сервер недоступен — попробуйте ещё раз",
        variant: "destructive",
      });
    } finally {
      setCollecting(false);
    }
  };

  const handleRefresh = async () => {
    if (dirty || refreshing || !sourceUrl || sourceUrl.includes("#")) return;

    const controller = new AbortController();
    refreshAbortRef.current?.abort();
    refreshAbortRef.current = controller;
    setRefreshing(true);
    setPublishChecks([]);

    try {
      const response = await fetch(`/api/products/${editId}/refresh`, {
        method: "POST",
        signal: controller.signal,
      });
      const data = (await response.json().catch(() => null)) as
        | { importId?: unknown; error?: { message?: string } }
        | null;

      if (!response.ok) {
        const serverMessage = data?.error?.message;
        if (response.status === 409) {
          toast({
            title: "Обновление уже идёт",
            description: serverMessage ?? "Дождитесь завершения текущего обновления",
          });
        } else if (response.status === 429) {
          toast({
            title: "Слишком часто, повторите позже",
            description: serverMessage ?? "Пауза между обновлениями ещё не прошла",
          });
        } else {
          toast({
            title: "Не удалось обновить данные",
            description: serverMessage ?? "Попробуйте ещё раз",
            variant: "destructive",
          });
        }
        return;
      }

      const importId = typeof data?.importId === "number" ? data.importId : null;
      if (importId === null) {
        toast({
          title: "Не удалось обновить данные",
          description: "Сервис не вернул идентификатор импорта",
          variant: "destructive",
        });
        return;
      }

      toast({
        title: "Обновление запущено",
        description: "Данные обновятся автоматически после завершения",
      });

      let delay = 2_000;
      while (!controller.signal.aborted) {
        await sleep(delay, controller.signal);
        if (controller.signal.aborted) return;

        const detailResponse = await fetch(`/api/importer/imports/${importId}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!detailResponse.ok) {
          delay = Math.min(delay * 2, 15_000);
          continue;
        }

        const details = (await detailResponse.json()) as ImportDetails;
        if (details.status === "pending" || details.status === "processing") {
          delay = 2_000;
          continue;
        }

        const failedItem = details.items.find((item) => item.status === "failed");
        if (details.status === "completed" && !failedItem) {
          toast({ title: "Данные обновлены", description: "Карточка перечитана с источника" });
        } else {
          toast({
            title: "Обновление завершилось с ошибкой",
            description:
              failedItem?.error ??
              "Не удалось получить данные источника — попробуйте позже",
            variant: "destructive",
          });
        }

        await loadProduct().catch(() => {});
        onSaved();
        return;
      }
    } catch {
      if (!controller.signal.aborted) {
        toast({
          title: "Не удалось обновить данные",
          description: "Сервер недоступен — попробуйте ещё раз",
          variant: "destructive",
        });
      }
    } finally {
      if (refreshAbortRef.current === controller) refreshAbortRef.current = null;
      if (!controller.signal.aborted) setRefreshing(false);
    }
  };

  // Чек-лист черновика — по сохранённым данным, а не по текущей форме
  const publishChecklist = useMemo<ChecklistItem[]>(() => {
    if (!savedProduct) return [];
    const gallery = savedProduct.images ?? [];
    const hasMainImage = Boolean(savedProduct.image && savedProduct.image.trim());
    const category = savedProduct.category;
    const specs = normalizeProductSpecs(savedProduct.specs);
    const filledSpecs = [
      specs.dollType,
      specs.productLine,
      specs.license,
      specs.character,
      specs.characterGroup,
      specs.theme,
      specs.material,
      specs.hairColor,
      specs.hairLength,
      specs.hairType,
      specs.hairMaterial,
      specs.eyelashes,
      specs.sculpt,
      specs.bodyType,
      specs.fashion,
      specs.accessories,
      specs.editionSize,
      specs.eyeColor,
      specs.skinTone,
      specs.ageMaxYears,
      specs.ageGroups,
      specs.pieces,
      specs.articulation,
      specs.batteryType,
      specs.collectible,
      specs.releaseYear,
      specs.countryOfOrigin,
      specs.series,
      specs.activity,
      specs.occasion,
      specs.packaging,
      specs.warranty,
      specs.highlights,
    ].filter(isFilledValue).length;

    const items: ChecklistItem[] = [
      {
        key: "price",
        label: "Цена больше нуля",
        ok: Number.isInteger(savedProduct.price) && savedProduct.price > 0,
      },
      {
        key: "image",
        label:
          gallery.length > 0 && !hasMainImage
            ? "Задайте главное фото"
            : "Выбрано главное фото",
        ok: hasMainImage,
      },
      {
        key: "description",
        label: "Добавлено описание",
        ok: savedProduct.description.trim() !== "",
      },
      {
        key: "category",
        label:
          !category
            ? "Категория не найдена"
            : category.slug === "imported"
              ? "Выберите категорию вместо «Импорт»"
              : "Категория не «Импорт»",
        ok: Boolean(category) && category.slug !== "imported",
      },
    ];

    // Мягкие предупреждения (этап 9): перевод и характеристики
    if (savedProduct.sourceName) {
      const translated = Boolean(savedProduct.translatedAt);
      items.push({
        key: "translation",
        label: translated
          ? "Название и описание переведены на русский"
          : "Перевод на русский не выполнен",
        ok: translated,
        advisory: true,
      });
    }
    items.push({
      key: "specs",
      label:
        filledSpecs > 0
          ? `Характеристики заполнены (${filledSpecs})`
          : "Характеристики не заполнены",
      ok: filledSpecs > 0,
      advisory: true,
    });

    return items;
  }, [savedProduct]);

  const refreshHasFragment = (sourceUrl ?? "").includes("#");
  const refreshDisabledHint = dirty
    ? "Сначала сохраните изменения"
    : collecting
      ? "Идёт сбор карточки"
      : !sourceUrl
        ? "Товар создан не через импорт"
        : refreshHasFragment
          ? "Ссылка содержит «#» — обновление недоступно"
          : null;

  // Живой предпросмотр карточки на витрине (из текущей формы)
  const mainImage = images.find((image) => image.isMain) ?? images[0];
  // Готовность к публикации: чек-лист для правой колонки
  const filledImages = images.filter((image) => image.url !== null).length;
  const readinessChecks = [
    { ok: form.name.trim().length > 1 && form.categoryId !== "", label: "Название и категория" },
    { ok: filledImages > 0, label: `Фото: ${filledImages}` },
    { ok: Number(form.price) > 0, label: "Цена" },
    { ok: !form.description.includes("[ПРОВЕРИТЬ]"), label: "Описание без пометки «[ПРОВЕРИТЬ]»" },
    { ok: form.specs.character.trim() !== "", label: "Персонаж указан" },
  ];
  const readinessPercent = Math.round(
    (readinessChecks.filter((check) => check.ok).length / readinessChecks.length) * 100,
  );

  // Скидка: старая цена выше новой - процент считается автоматически
  const discountPercent = (() => {
    const price = Number(form.price);
    const oldPrice = Number(form.oldPrice);
    return oldPrice > 0 && price > 0 && oldPrice > price
      ? Math.round((1 - price / oldPrice) * 100)
      : 0;
  })();

  const previewProduct = useMemo<Product | null>(() => {
    if (!mainImage) return null;
    const category = categories.find((item) => item.id === Number.parseInt(form.categoryId, 10));
    const price = Number(form.price.replace(",", "."));
    const oldParsed = Number(form.oldPrice.replace(",", "."));
    const oldPrice =
      form.oldPrice.trim() !== "" && Number.isFinite(oldParsed) && oldParsed > price
        ? Math.round(oldParsed)
        : null;
    return {
      id: 0,
      slug: "",
      name: form.name.trim() || "Название товара",
      description: form.description.trim() || "Описание товара",
      price: Number.isFinite(price) && price >= 1 ? Math.round(price) : 0,
      oldPrice,
      image: mainImage.url ?? mainImage.preview,
      rating: autoStats.rating,
      reviewsCount: autoStats.reviewsCount,
      badge: form.badge === "none" ? null : form.badge,
      brand: form.brand.trim() || "Zetashop",
      ageMin: toInt(form.ageMin, 3, 0, 18),
      stock: toInt(form.stock, 25, 0, 100_000),
      featured: form.featured,
      categoryId: category?.id ?? 0,
      collections: collections
        .filter((collection) => form.collectionIds.includes(collection.id))
        .map((collection) => ({ id: collection.id, slug: collection.slug, name: collection.name })),
      category: {
        id: category?.id ?? 0,
        slug: category?.slug ?? "",
        name: category?.name ?? "Категория не выбрана",
      },
    };
  }, [form, mainImage, categories, collections, autoStats]);

  // ---------- Рендер ----------

  if (loading) {
    return (
      <div className="space-y-5">
        <div className="flex items-center gap-3">
          <Skeleton className="size-10 rounded-full" />
          <div className="space-y-2">
            <Skeleton className="h-6 w-64" />
            <Skeleton className="h-4 w-44" />
          </div>
        </div>
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="space-y-5">
            {[0, 1, 2, 3].map((index) => (
              <Skeleton key={index} className="h-56 w-full rounded-xl" />
            ))}
          </div>
          <Skeleton className="hidden h-96 w-full rounded-xl lg:block" />
        </div>
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-gray-300 py-16 text-center">
        <PackageSearch className="size-12 text-gray-300" aria-hidden="true" />
        <p className="text-base font-bold text-gray-900">Товар не найден</p>
        <p className="max-w-xs text-sm text-gray-500">
          Возможно, он был удалён. Вернитесь к списку и обновите его.
        </p>
        <Button type="button" variant="outline" onClick={onBack} className="mt-1 rounded-full">
          <ArrowLeft className="size-4" aria-hidden="true" />
          К списку товаров
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-24 lg:pb-0">
      <VisibleSpecFieldsProvider fields={visibleSpecFields} showEmptyValues={showEmptySpecs || isNew}>
      {/* Шапка страницы */}
      {/* Шапка редактора: закреплена при прокрутке; сохранить/отменить справа */}
      <div className="sticky top-0 z-30 -mx-4 flex flex-wrap items-center gap-3 border-b border-gray-200/70 bg-[#F5F5F5]/95 px-4 py-2.5 backdrop-blur dark:bg-neutral-950/95 sm:-mx-6 sm:px-6 xl:-mx-8 xl:px-8">
        <Button
          type="button"
          variant="outline"
          onClick={requestBack}
          className="rounded-full border-gray-300"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          К списку товаров
        </Button>
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-gray-900 sm:text-2xl">
            {isNew ? "Новый товар" : "Редактирование товара"}
          </h1>
          <p className="mt-0.5 text-sm text-gray-500">
            {isNew
              ? "Заполните данные - товар сразу появится на витрине"
              : slug
                ? `ID ${editId} · /${slug}`
                : `ID ${editId}`}
          </p>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {dirty ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700">
              <span className="size-1.5 rounded-full bg-amber-500" aria-hidden="true" />
              Есть несохранённые изменения
            </span>
          ) : null}
          <Button
            type="button"
            variant="outline"
            onClick={requestBack}
            disabled={saving}
            className="rounded-full"
          >
            Отменить
          </Button>
          <Button
            type="button"
            disabled={saving || collecting}
            onClick={() => void handleSave()}
            className="rounded-full bg-[#CC0000] text-white hover:bg-[#A80000]"
          >
            {saving ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                Сохраняем…
              </>
            ) : (
              <>
                <Save className="size-4" aria-hidden="true" />
                {isNew ? "Создать товар" : "Сохранить изменения"}
              </>
            )}
          </Button>
        </div>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[180px_minmax(0,1fr)_340px]">
        {/* Разделы формы: слева на десктопе, зафиксированы при прокрутке */}
        <nav aria-label="Разделы формы" className="lg:sticky lg:top-[68px]">
          <div className="flex flex-wrap gap-2 rounded-xl border border-gray-200 bg-white p-2.5 lg:flex-col">
            {[
              ["pf-photos", `Фото ${images.length}`],
              ["pf-main", "Основное"],
              ["pf-price", "Цена"],
              ["pf-specs", "Характеристики"],
              ["pf-import", "Импорт"],
              ["pf-codes", "Коды площадок"],
            ].map(([id, label]) => (
              <a
                key={id}
                href={`#${id}`}
                className="rounded-full border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 transition-colors hover:border-[#CC0000] hover:text-[#CC0000] lg:rounded-md lg:border-transparent lg:px-2.5 lg:py-2 lg:hover:bg-gray-50"
              >
                {label}
              </a>
            ))}
          </div>
        </nav>

        {/* Левая колонка — секции формы. Пока идёт сбор, форма недоступна для
            правок: loadProduct() после сбора перезапишет и затрёт изменения. */}
        <div className="space-y-5" inert={collecting}>
          {/* Фото первыми: их правят чаще всего */}
          <Card>
            <CardHeader>
              <span id="pf-photos" className="block" />
              <CardTitle className="text-base">Фотографии *</CardTitle>
              <CardDescription>
                Загрузите с компьютера или выберите из библиотеки. Порядок меняется
                перетаскиванием, звёздочкой назначается главная — она показывается
                на карточке товара
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ImageManager images={images} setImages={updateImages} library={library} reloadLibrary={reloadLibrary} />
            </CardContent>
          </Card>

          {/* Фото из YouLoveIt (этап 9): кандидаты импорта для ручного выбора */}
          {savedProduct !== null && savedProduct.sourceUrl !== null && savedProduct.sourceUrl !== undefined ? (
            <CandidatePhotos
              productId={savedProduct.id}
              sources={savedProduct.sources ?? []}
              existingUrls={new Set(images.map((image) => image.url).filter((url): url is string => url !== null))}
              onAddPhoto={(url) =>
                updateImages((prev) =>
                  prev.some((image) => image.url === url)
                    ? prev
                    : [...prev, { key: uid(), url, preview: url, isMain: prev.length === 0, isHover: false }],
                )
              }
              onChosen={() => void loadProduct().catch(() => {})}
            />
          ) : null}

          <Card>
            <CardHeader>
              <span id="pf-main" className="block" />
              <CardTitle className="text-base">Основная информация</CardTitle>
              <CardDescription>Название, категория и описание на странице товара</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-[2fr_1fr_1fr]">
                <div>
                  <Label htmlFor="pe-name">Название *</Label>
                  <Input
                    id="pe-name"
                    value={form.name}
                    onChange={(e) => set("name", e.target.value)}
                    placeholder="Например: Кукла «София» с набором аксессуаров"
                    className="mt-1.5"
                    maxLength={MAX_NAME_LENGTH}
                    disabled={collecting}
                  />
                  <SourceFieldSelect
                    field="name"
                    sources={sources}
                    value={form.name}
                    onChange={(value) => set("name", value)}
                    disabled={collecting}
                  />
                </div>
                <div>
                  <Label htmlFor="pe-brand">Бренд</Label>
                  <Input
                    id="pe-brand"
                    value={form.brand}
                    onChange={(e) => set("brand", e.target.value)}
                    className="mt-1.5"
                    maxLength={80}
                  />
                </div>
                <div>
                  <Label htmlFor="pe-category">Категория *</Label>
                  <Select value={form.categoryId} onValueChange={(value) => set("categoryId", value)}>
                    <SelectTrigger id="pe-category" className="mt-1.5 w-full">
                      <SelectValue placeholder="Выберите категорию" />
                    </SelectTrigger>
                    <SelectContent>
                      {categories.map((category) => (
                        <SelectItem key={category.id} value={String(category.id)}>
                          {category.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Оригиналы учёта (EN) и шиппер: витрина эти данные не показывает */}
              <div className="rounded-xl border border-dashed border-gray-200 p-3.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">
                  Оригинальные данные (учёт) — не показываются на сайте
                </p>
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="pe-source-name">Оригинальное название</Label>
                    <Input
                      id="pe-source-name"
                      value={form.sourceName}
                      onChange={(e) => set("sourceName", e.target.value)}
                      maxLength={200}
                      className="mt-1.5"
                      placeholder="Barbie Signature Doll"
                    />
                  </div>
                  <div>
                    <Label htmlFor="pe-brand-original">Бренд (оригинал)</Label>
                    <Input
                      id="pe-brand-original"
                      value={form.brandOriginal}
                      onChange={(e) => set("brandOriginal", e.target.value)}
                      maxLength={80}
                      className="mt-1.5"
                      placeholder="Barbie"
                    />
                  </div>
                  <div>
                    <Label htmlFor="pe-line-original">Линейка (оригинал)</Label>
                    <Input
                      id="pe-line-original"
                      value={form.lineOriginal}
                      onChange={(e) => set("lineOriginal", e.target.value)}
                      maxLength={80}
                      className="mt-1.5"
                      placeholder="Signature"
                    />
                  </div>
                  <div>
                    <Label htmlFor="pe-character-original">Персонаж (оригинал)</Label>
                    <Input
                      id="pe-character-original"
                      value={form.characterOriginal}
                      onChange={(e) => set("characterOriginal", e.target.value)}
                      maxLength={80}
                      className="mt-1.5"
                      placeholder="Barbie"
                    />
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Особенности товара">
                  {(
                    [
                      ["shipperAvailable", "Шиппер", "Шиппер (транспортная коробка): покупатель сможет заказать с ней"],
                      ["orderable", "Под заказ", "Под заказ: можно купить при отсутствии на складе"],
                      ["clearance", "Ликвидация", "Ликвидация: распродаётся до обнуления остатков"],
                    ] as const
                  ).map(([key, label, title]) => {
                    const active = form[key];
                    return (
                      <button
                        key={key}
                        type="button"
                        title={title}
                        aria-pressed={active}
                        onClick={() => set(key, !active)}
                        className={cn(
                          "rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
                          active
                            ? "border-[#CC0000] bg-[#CC0000] text-white"
                            : "border-gray-300 bg-white text-gray-600 hover:border-[#CC0000] hover:text-[#CC0000]",
                        )}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <Label
                    htmlFor="pe-prepayment"
                    className="text-xs font-semibold uppercase tracking-wide text-gray-400"
                  >
                    Предоплата
                  </Label>
                  <Select
                    value={String(form.prepaymentAmount)}
                    onValueChange={(value) => set("prepaymentAmount", Number(value))}
                  >
                    <SelectTrigger id="pe-prepayment" className="h-9 w-36">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="0">Нет</SelectItem>
                      <SelectItem value="1000">1000 ₽</SelectItem>
                      <SelectItem value="5000">5000 ₽</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

              <div>
                <Label htmlFor="pe-description">Описание *</Label>
                <Textarea
                  id="pe-description"
                  rows={6}
                  value={form.description}
                  onChange={(e) => set("description", e.target.value)}
                  placeholder="Расскажите про куклу: что в комплекте, чем особенна, кому подойдёт…"
                  className="mt-1.5 resize-y"
                  maxLength={MAX_DESCRIPTION_LENGTH}
                  disabled={collecting}
                />
                <p className="mt-1.5 text-xs text-gray-400">
                  {form.description.length} / {MAX_DESCRIPTION_LENGTH} символов
                </p>
                {form.description.includes("[ПРОВЕРИТЬ]") ? (
                  <p className="mt-1.5 text-xs font-semibold text-amber-700">
                    ⚠ В тексте осталась пометка «[ПРОВЕРИТЬ]» — уберите её перед публикацией
                  </p>
                ) : null}
                <SourceFieldSelect
                  field="description"
                  sources={sources}
                  value={form.description}
                  onChange={(value) => set("description", value)}
                  disabled={collecting}
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <span id="pf-price" className="block" />
              <CardTitle className="text-base">Цена и наличие</CardTitle>
              <CardDescription>
                Старая цена показывается зачёркнутой — скидка считается автоматически
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <div>
                  <Label htmlFor="pe-price">Цена, ₽ *</Label>
                  <Input
                    id="pe-price"
                    type="number"
                    min={productStatus === "draft" ? 0 : 1}
                    inputMode="numeric"
                    value={form.price}
                    onChange={(e) => set("price", e.target.value)}
                    placeholder="3499"
                    className="mt-1.5"
                  />
                </div>
                <div>
                  <Label htmlFor="pe-oldprice">Старая цена, ₽</Label>
                  <Input
                    id="pe-oldprice"
                    type="number"
                    min={0}
                    inputMode="numeric"
                    value={form.oldPrice}
                    onChange={(e) => set("oldPrice", e.target.value)}
                    placeholder="Не указана"
                    className="mt-1.5"
                  />
                  {discountPercent > 0 ? (
                    <span className="mt-1.5 inline-block rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-700">
                      −{discountPercent}%
                    </span>
                  ) : null}
                </div>
                <div>
                  <Label htmlFor="pe-stock">Остаток, шт.</Label>
                  <Input
                    id="pe-stock"
                    type="number"
                    min={0}
                    inputMode="numeric"
                    value={form.stock}
                    onChange={(e) => set("stock", e.target.value)}
                    className="mt-1.5"
                  />
                </div>
                <div>
                  <Label htmlFor="pe-age">Возраст от, лет</Label>
                  <Input
                    id="pe-age"
                    type="number"
                    min={0}
                    max={18}
                    inputMode="numeric"
                    value={form.ageMin}
                    onChange={(e) => set("ageMin", e.target.value)}
                    className="mt-1.5"
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          {!isNew && (productStatus === "draft" || Boolean(sourceUrl)) ? (
            <Card className="py-0">
              <span id="pf-import" className="block" />
              <Accordion type="single" collapsible>
                <AccordionItem value="import" className="border-none">
                  <AccordionTrigger className="px-6 py-4 hover:no-underline">
                    <div className="text-left">
                      <CardTitle className="text-base">Импорт</CardTitle>
                      <CardDescription>
                        Данные из источника. Цену в рублях заполняет администратор
                      </CardDescription>
                    </div>
                  </AccordionTrigger>
                  <AccordionContent className="space-y-4 px-6">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">
                      Статус
                    </p>
                    <p className="mt-1 text-sm font-semibold text-gray-900">
                      {productStatusLabel(productStatus)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">
                      Источник
                    </p>
                    <p className="mt-1 text-sm font-semibold text-gray-900">
                      {sourceSite ? importSourceLabel(sourceSite) : "—"}
                    </p>
                  </div>
                  <div className="sm:col-span-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">
                      Ссылка на источник
                    </p>
                    {sourceUrl ? (
                      safeHttpUrl(sourceUrl) ? (
                        <a
                          href={safeHttpUrl(sourceUrl) as string}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-1 flex items-start gap-1 break-all text-sm text-gray-700 underline decoration-gray-300 underline-offset-2 hover:text-gray-900"
                        >
                          {sourceUrl}
                          <ExternalLink className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                        </a>
                      ) : (
                        <p className="mt-1 break-all text-sm text-gray-700">{sourceUrl}</p>
                      )
                    ) : (
                      <p className="mt-1 text-sm text-gray-500">—</p>
                    )}
                  </div>
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">
                      Цена источника
                    </p>
                    <p className="mt-1 text-sm text-gray-700">
                      {formatOriginalPrice(originalPrice, originalCurrency) ?? "—"}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">
                      Последнее обновление
                    </p>
                    <p className="mt-1 text-sm text-gray-700">{formatImportDate(lastScrapedAt)}</p>
                  </div>
                </div>

                <div className="border-t border-gray-100 pt-4">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!sourceUrl || refreshHasFragment || dirty || refreshing || collecting}
                    onClick={() => void handleRefresh()}
                    title={refreshDisabledHint ?? undefined}
                    className="rounded-full"
                  >
                    {refreshing ? (
                      <>
                        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                        Обновляем…
                      </>
                    ) : (
                      <>
                        <RefreshCw className="size-4" aria-hidden="true" />
                        Обновить данные из источника
                      </>
                    )}
                  </Button>
                  {refreshDisabledHint ? (
                    <p className="mt-1.5 text-xs text-amber-700">{refreshDisabledHint}</p>
                  ) : null}
                  {refreshing ? (
                    <p className="mt-1.5 text-xs text-gray-500" aria-live="polite">
                      Запрашиваем данные источника — это может занять до минуты
                    </p>
                  ) : null}
                  <p className="mt-2 text-xs leading-snug text-gray-400">
                    Цена в рублях, название и описание не изменятся. Удалённые
                    фотографии не вернутся.
                  </p>
                </div>

                {/* Перевод (этап 9): доступен для импортированных товаров с оригиналом */}
                {savedProduct?.sourceName ? (
                  <div className="border-t border-gray-100 pt-4">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={dirty || translating || collecting}
                      onClick={() => void handleTranslate()}
                      title={
                        dirty
                          ? "Сначала сохраните изменения"
                          : collecting
                            ? "Идёт сбор карточки"
                            : undefined
                      }
                      className="rounded-full"
                    >
                      {translating ? (
                        <>
                          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                          Переводим…
                        </>
                      ) : (
                        <>
                          <Sparkles className="size-4" aria-hidden="true" />
                          {savedProduct.translatedAt ? "Перевести заново" : "Перевести на русский"}
                        </>
                      )}
                    </Button>
                    {translating ? (
                      <p className="mt-1.5 text-xs text-amber-600" role="status">
                        Перевод выполняется через LLM — это может занять до 5–7 минут.
                        Не закрывайте страницу: результат появится автоматически.
                      </p>
                    ) : savedProduct.translatedAt ? (
                      <p className="mt-1.5 text-xs text-gray-500">
                        Автоперевод: {formatImportDate(savedProduct.translatedAt)}. Оригинал EN
                        сохранён в базе — кнопка «Перевести заново» применит его к текущим
                        значениям из источника.
                      </p>
                    ) : (
                      <p className="mt-1.5 text-xs text-gray-400">
                        Переведёт название, описание и характеристики на русский. Цена и
                        другие ручные поля не изменятся.
                      </p>
                    )}
                  </div>
                ) : null}

                {/* Ссылки на товар: список источников и сборка карточки */}
                <div className="border-t border-gray-100 pt-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">
                    Ссылки на товар
                  </p>
                  {sources.length === 0 ? (
                    <p className="mt-2 text-xs text-gray-400">
                      Ссылок пока нет — добавьте ссылку на источник товара.
                    </p>
                  ) : (
                    <ul className="mt-2 space-y-2">
                      {sources.map((source) => (
                        <li key={source.id} className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-gray-900">
                              {sourceNameLabel(source.source)}
                            </p>
                            {source.url ? (
                              <p className="break-all text-xs text-gray-500">{source.url}</p>
                            ) : null}
                            <p className="text-xs text-gray-400">
                              {SOURCE_STATUS_LABELS[source.status] ?? source.status}
                            </p>
                            {source.status === "error" && source.error ? (
                              <p className="mt-0.5 text-xs text-[#CC0000]">{source.error}</p>
                            ) : null}
                          </div>
                          {source.source !== "translation" && source.name ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={dirty || collecting || creatingProductFromId !== null}
                              onClick={() => void handleCreateProductFromSource(source)}
                              title={
                                dirty
                                  ? "Сначала сохраните изменения"
                                  : creatingProductFromId !== null
                                    ? "Создаём товар…"
                                    : "Черновик с именем и фото варианта"
                              }
                              className="shrink-0 rounded-full"
                            >
                              {creatingProductFromId === source.id ? "Создаём…" : "Создать товар"}
                            </Button>
                          ) : null}
                          {isSystemSourceRow(source, { sourceUrl }) ? null : (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={dirty || collecting || removingSourceId !== null}
                              onClick={() => void handleRemoveSource(source)}
                              title={
                                dirty
                                  ? "Сначала сохраните изменения"
                                  : collecting
                                    ? "Идёт сбор карточки"
                                    : removingSourceId !== null
                                      ? "Убираем ссылку…"
                                      : undefined
                              }
                              className="shrink-0 rounded-full"
                            >
                              {removingSourceId === source.id ? "Убираем…" : "Убрать"}
                            </Button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                    <Input
                      id="pe-source-url"
                      type="url"
                      inputMode="url"
                      placeholder="https://www.amazon.com/dp/..."
                      value={newSourceUrl}
                      onChange={(e) => setNewSourceUrl(e.target.value)}
                      disabled={dirty || collecting || addingSource}
                      className="sm:max-w-md"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      disabled={dirty || collecting || addingSource || newSourceUrl.trim() === ""}
                      onClick={() => void handleAddSource()}
                      title={
                        dirty
                          ? "Сначала сохраните изменения"
                          : collecting
                            ? "Идёт сбор карточки"
                            : addingSource
                              ? "Добавляем ссылку…"
                              : newSourceUrl.trim() === ""
                                ? "Введите ссылку"
                                : undefined
                      }
                      className="shrink-0 rounded-full"
                    >
                      {addingSource ? (
                        <>
                          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                          Добавляем…
                        </>
                      ) : (
                        "Добавить"
                      )}
                    </Button>
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    disabled={dirty || collecting || collectableSources.length === 0}
                    onClick={() => void handleCollect()}
                    title={
                      dirty
                        ? "Сначала сохраните изменения"
                        : collecting
                          ? "Идёт сбор карточки"
                          : collectableSources.length === 0
                            ? "Нет ссылок для сборки"
                            : undefined
                    }
                    className="mt-3 rounded-full"
                  >
                    {collecting ? (
                      <>
                        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                        Собираем…
                      </>
                    ) : (
                      "Собрать карточку"
                    )}
                  </Button>
                  {collectProgress ? (
                    <p className="mt-1.5 text-xs text-gray-500" aria-live="polite">
                      Собрано {collectProgress.done} из {collectProgress.total}
                    </p>
                  ) : null}
                </div>

                {/* Оригинал (EN): база хранит исходные данные источника,
                    витрина и поиск работают по русским полям и вариантам написания */}
                {savedProduct?.sourceName || savedProduct?.brandOriginal ? (
                  <div className="border-t border-gray-100 pt-4">
                    <details>
                      <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-gray-400 hover:text-gray-600">
                        Оригинал (EN)
                      </summary>
                      <dl className="mt-2 space-y-2 text-sm text-gray-700">
                        {savedProduct.brandOriginal ? (
                          <div>
                            <dt className="text-xs text-gray-400">Бренд в источнике</dt>
                            <dd>{savedProduct.brandOriginal}</dd>
                          </div>
                        ) : null}
                        {savedProduct.sourceName ? (
                          <div>
                            <dt className="text-xs text-gray-400">Название</dt>
                            <dd>{savedProduct.sourceName}</dd>
                          </div>
                        ) : null}
                        {savedProduct.sourceDescription ? (
                          <div>
                            <dt className="text-xs text-gray-400">Описание</dt>
                            <dd className="whitespace-pre-line break-words">
                              {savedProduct.sourceDescription}
                            </dd>
                          </div>
                        ) : null}
                      </dl>
                    </details>
                  </div>
                ) : null}
                  </AccordionContent>
                </AccordionItem>
              </Accordion>
            </Card>
          ) : null}

          {!isNew && productStatus === "draft" ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Публикация</CardTitle>
                <CardDescription>
                  Чек-лист по сохранённым данным. Публикация не меняет цену и остальные поля
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <ul className="space-y-2" aria-label="Чек-лист перед публикацией">
                  {publishChecklist.map((check) => (
                    <li key={check.key} className="flex items-start gap-2 text-sm">
                      {check.ok ? (
                        <CheckCircle2
                          className="mt-0.5 size-4 shrink-0 text-emerald-600"
                          aria-hidden="true"
                        />
                      ) : check.advisory ? (
                        <Info className="mt-0.5 size-4 shrink-0 text-amber-500" aria-hidden="true" />
                      ) : (
                        <Circle
                          className="mt-0.5 size-4 shrink-0 text-gray-300"
                          aria-hidden="true"
                        />
                      )}
                      <span
                        className={
                          check.ok
                            ? "text-gray-600"
                            : check.advisory
                              ? "font-medium text-amber-800"
                              : "font-medium text-gray-900"
                        }
                      >
                        {check.label}
                      </span>
                      <span className="sr-only">{check.ok ? "— готово" : "— не выполнено"}</span>
                    </li>
                  ))}
                </ul>

                {dirty ? (
                  <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    Есть несохранённые изменения — чек-лист и публикация используют
                    сохранённые данные. Сначала сохраните изменения.
                  </p>
                ) : null}

                {publishChecks.length > 0 ? (
                  <div
                    role="alert"
                    className="rounded-lg border border-[#F5C2C2] bg-[#FCE8E8] px-3 py-2 text-sm text-[#A80000]"
                  >
                    <p className="font-semibold">Публикация не прошла проверки:</p>
                    <ul className="mt-1 list-disc space-y-1 pl-5">
                      {publishChecks.map((check) => (
                        <li key={`${check.field}:${check.message}`}>{check.message}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <div>
                  <Button
                    type="button"
                    disabled={dirty || publishing}
                    onClick={() => setConfirmPublish(true)}
                    title={dirty ? "Сначала сохраните изменения" : undefined}
                    className="rounded-full bg-[#CC0000] text-white hover:bg-[#A80000]"
                  >
                    {publishing ? (
                      <>
                        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                        Публикуем…
                      </>
                    ) : (
                      <>
                        <Send className="size-4" aria-hidden="true" />
                        Опубликовать
                      </>
                    )}
                  </Button>
                  {dirty ? (
                    <p className="mt-1.5 text-xs text-amber-700">Сначала сохраните изменения</p>
                  ) : (
                    <p className="mt-1.5 text-xs text-gray-400">
                      Товар станет виден на витрине. Повторная публикация безопасна.
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Характеристики и метка</CardTitle>
              <CardDescription>
                Метка показывается на карточке; рейтинг и отзывы заполняются
                автоматически из отзывов покупателей
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <Label htmlFor="pe-badge">Метка на карточке</Label>
                  <Select value={form.badge} onValueChange={(value) => set("badge", value)}>
                    <SelectTrigger id="pe-badge" className="mt-1.5 w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {BADGE_OPTIONS.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                  {form.badge === "new" ? (
                    <p className="mt-1 text-xs text-gray-400">
                      {savedProduct?.newUntil
                        ? `Новинка действует до ${formatImportDate(savedProduct.newUntil)}`
                        : "Таймер 30 дней запустится при сохранении"}
                    </p>
                  ) : null}
                <div className="sm:col-span-2">
                  <Label>Рейтинг и отзывы</Label>
                  <div
                    className="mt-1.5 flex h-9 items-center gap-2 rounded-md border border-gray-200 bg-gray-50 px-3 text-sm text-gray-600"
                    aria-label="Рейтинг и количество отзывов — заполняются автоматически"
                  >
                    {autoStats.reviewsCount > 0 ? (
                      <>
                        <Stars rating={autoStats.rating} />
                        <span className="font-semibold text-gray-800">
                          {autoStats.rating.toFixed(1)}
                        </span>
                        <span className="text-gray-500">
                          {autoStats.reviewsCount}{" "}
                          {pluralize(autoStats.reviewsCount, "отзыв", "отзыва", "отзывов")}
                        </span>
                      </>
                    ) : (
                      <span>Пока нет отзывов</span>
                    )}
                    <Lock
                      className="ml-auto size-3.5 shrink-0 text-gray-400"
                      aria-hidden="true"
                    />
                  </div>
                  <p className="mt-1.5 text-xs leading-snug text-gray-400">
                    Рассчитывается автоматически из реальных оценок и отзывов
                    покупателей — вручную не редактируется
                  </p>
                </div>
              </div>

              {/* Коллекции (m:n): товар может входить в несколько; фильтр витрины */}
              <div className="mt-4">
                <Label>Коллекции</Label>
                {collections.length === 0 ? (
                  <p className="mt-1.5 text-xs leading-snug text-gray-400">
                    Коллекций пока нет — создайте их в разделе «Коллекции» админ-панели
                  </p>
                ) : (
                  <>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {collections.map((collection) => {
                        const selected = form.collectionIds.includes(collection.id);
                        return (
                          <button
                            key={collection.id}
                            type="button"
                            onClick={() => {
                              set(
                                "collectionIds",
                                selected
                                  ? form.collectionIds.filter((id) => id !== collection.id)
                                  : [...form.collectionIds, collection.id],
                              );
                            }}
                            aria-pressed={selected}
                            aria-label={`Коллекция: ${collection.name}`}
                            className={cn(
                              "rounded-full px-3 py-1.5 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/40",
                              selected
                                ? "bg-[#CC0000] text-white shadow-sm"
                                : "bg-gray-100 text-gray-700 ring-1 ring-gray-200 hover:ring-gray-400",
                            )}
                          >
                            {selected && <span aria-hidden="true">✓ </span>}
                            {collection.name}
                          </button>
                        );
                      })}
                    </div>
                    <p className="mt-1.5 text-xs leading-snug text-gray-400">
                      Серии и тематики: товар может входить в нескольких коллекциях; на
                      витрине работает фильтр «Коллекция»
                    </p>
                  </>
                )}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <span id="pf-specs" className="block" />
              <CardTitle className="text-base">Характеристики карточки</CardTitle>
              <CardDescription>
                Показываются на странице товара в разделе «Характеристики». Пустые
                поля на витрине не выводятся
              </CardDescription>
              <button
                type="button"
                onClick={() => setShowEmptySpecs((value) => !value)}
                className="mt-2 w-fit rounded-full border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-600 transition-colors hover:border-[#CC0000] hover:text-[#CC0000]"
              >
                {showEmptySpecs
                  ? "Скрыть пустые поля"
                  : `Добавить пустые поля (${
                      Object.values(form.specs).filter((value) => !String(value).trim()).length
                    })`}
              </button>
            </CardHeader>
            <CardContent className="space-y-6">
              {/* Общее */}
              <SpecGroup title="Общее">
                <div className="grid gap-4 sm:grid-cols-2">
                  <SpecOptionField
                    id="pe-spec-dolltype"
                    label={SPEC_LABELS.dollType}
                    field="dollType"
                    value={form.specs.dollType}
                    onChange={(value) => setSpec("dollType", value)}
                  />
                  <SpecOptionField
                    id="pe-spec-productline"
                    label={SPEC_LABELS.productLine}
                    field="productLine"
                    value={form.specs.productLine}
                    onChange={(value) => setSpec("productLine", value)}
                  />
                  <SpecOptionField
                    id="pe-spec-license"
                    label={SPEC_LABELS.license}
                    field="license"
                    value={form.specs.license}
                    onChange={(value) => setSpec("license", value)}
                  />
                  <SpecOptionField
                    id="pe-spec-character"
                    label={SPEC_LABELS.character}
                    field="character"
                    value={form.specs.character}
                    onChange={(value) => setSpec("character", value)}
                  />
                  <SpecOptionField
                    id="pe-spec-charactergroup"
                    label={SPEC_LABELS.characterGroup}
                    field="characterGroup"
                    value={form.specs.characterGroup}
                    onChange={(value) => setSpec("characterGroup", value)}
                  />
                  <SpecOptionListField
                    id="pe-spec-theme"
                    label={SPEC_LABELS.theme}
                    field="theme"
                    value={form.specs.theme}
                    onChange={(value) => setSpec("theme", value)}
                  />
                  <SpecOptionField
                    id="pe-spec-activity"
                    label={SPEC_LABELS.activity}
                    field="activity"
                    value={form.specs.activity}
                    onChange={(value) => setSpec("activity", value)}
                  />
                  <SpecOptionField
                    id="pe-spec-material"
                    label={SPEC_LABELS.material}
                    field="material"
                    value={form.specs.material}
                    onChange={(value) => setSpec("material", value)}
                  />
                  <SpecOptionField
                    id="pe-spec-packaging"
                    label={SPEC_LABELS.packaging}
                    field="packaging"
                    value={form.specs.packaging}
                    onChange={(value) => setSpec("packaging", value)}
                  />
                </div>
              </SpecGroup>

              {/* Производство (этап 9): год выпуска, страна и серия */}
              <SpecGroup title="Производство">
                <div className="grid gap-4 sm:grid-cols-2">
                  <SpecField
                    id="pe-spec-releaseyear"
                    label={SPEC_LABELS.releaseYear}
                    value={form.specs.releaseYear}
                    onChange={(value) => setSpec("releaseYear", value)}
                    placeholder="2024"
                    numeric
                    maxLength={4}
                  />
                  <SpecOptionField
                    id="pe-spec-country"
                    label={SPEC_LABELS.countryOfOrigin}
                    field="countryOfOrigin"
                    value={form.specs.countryOfOrigin}
                    onChange={(value) => setSpec("countryOfOrigin", value)}
                  />
                  <SpecOptionField
                    id="pe-spec-series"
                    label={SPEC_LABELS.series}
                    field="series"
                    value={form.specs.series}
                    onChange={(value) => setSpec("series", value)}
                    // Список серий зависит от выбранной линейки
                    parentValue={form.specs.productLine}
                  />
                </div>
              </SpecGroup>

              {/* Внешность */}
              <SpecGroup title="Внешность">
                <div className="grid gap-4 sm:grid-cols-2">
                  <SpecOptionField
                    id="pe-spec-haircolor"
                    label={SPEC_LABELS.hairColor}
                    field="hairColor"
                    value={form.specs.hairColor}
                    onChange={(value) => setSpec("hairColor", value)}
                  />
                  <SpecOptionField
                    id="pe-spec-hairlength"
                    label={SPEC_LABELS.hairLength}
                    field="hairLength"
                    value={form.specs.hairLength}
                    onChange={(value) => setSpec("hairLength", value)}
                  />
                  <SpecOptionField
                    id="pe-spec-hairtype"
                    label={SPEC_LABELS.hairType}
                    field="hairType"
                    value={form.specs.hairType}
                    onChange={(value) => setSpec("hairType", value)}
                    parentValue={form.specs.hairLength}
                  />
                  <SpecOptionField
                    id="pe-spec-eyecolor"
                    label={SPEC_LABELS.eyeColor}
                    field="eyeColor"
                    value={form.specs.eyeColor}
                    onChange={(value) => setSpec("eyeColor", value)}
                  />
                  <SpecOptionField
                    id="pe-spec-skintone"
                    label={SPEC_LABELS.skinTone}
                    field="skinTone"
                    value={form.specs.skinTone}
                    onChange={(value) => setSpec("skinTone", value)}
                  />
                  <SpecOptionField
                    id="pe-spec-hairmaterial"
                    label={SPEC_LABELS.hairMaterial}
                    field="hairMaterial"
                    value={form.specs.hairMaterial}
                    onChange={(value) => setSpec("hairMaterial", value)}
                  />
                  <SpecOptionField
                    id="pe-spec-eyelashes"
                    label={SPEC_LABELS.eyelashes}
                    field="eyelashes"
                    value={form.specs.eyelashes}
                    onChange={(value) => setSpec("eyelashes", value)}
                  />
                  <SpecOptionField
                    id="pe-spec-sculpt"
                    label={SPEC_LABELS.sculpt}
                    field="sculpt"
                    value={form.specs.sculpt}
                    onChange={(value) => setSpec("sculpt", value)}
                  />
                  <SpecOptionField
                    id="pe-spec-bodytype"
                    label={SPEC_LABELS.bodyType}
                    field="bodyType"
                    value={form.specs.bodyType}
                    onChange={(value) => setSpec("bodyType", value)}
                  />
                  <SpecOptionField
                    id="pe-spec-fashion"
                    label={SPEC_LABELS.fashion}
                    field="fashion"
                    value={form.specs.fashion}
                    onChange={(value) => setSpec("fashion", value)}
                  />
                  <SpecOptionField
                    id="pe-spec-accessories"
                    label={SPEC_LABELS.accessories}
                    field="accessories"
                    value={form.specs.accessories}
                    onChange={(value) => setSpec("accessories", value)}
                  />
                  <SpecField
                    id="pe-spec-editionsize"
                    label={SPEC_LABELS.editionSize}
                    value={form.specs.editionSize}
                    onChange={(value) => setSpec("editionSize", value)}
                  />
                </div>
              </SpecGroup>

              {/* Возраст и набор */}
              <SpecGroup title="Возраст и набор">
                <div className="grid gap-4 sm:grid-cols-2">
                  <SpecField
                    id="pe-spec-agemax"
                    label="Возраст до, лет"
                    value={form.specs.ageMax}
                    onChange={(value) => setSpec("ageMax", value)}
                    placeholder="Дополняет «Возраст от» выше"
                    numeric
                    maxLength={2}
                  />
                  <SpecField
                    id="pe-spec-pieces"
                    label={SPEC_LABELS.pieces}
                    value={form.specs.pieces}
                    onChange={(value) => setSpec("pieces", value)}
                    placeholder="14"
                    numeric
                    maxLength={6}
                  />
                  <SpecOptionListField
                    id="pe-spec-agegroups"
                    label={SPEC_LABELS.ageGroups}
                    field="ageGroups"
                    value={form.specs.ageGroups}
                    onChange={(value) => setSpec("ageGroups", value)}
                  />
                  <TriField
                    id="pe-spec-choking"
                    label={SPEC_LABELS.chokingHazard}
                    value={form.specs.chokingHazard}
                    onChange={(value) => setSpec("chokingHazard", value)}
                  />
                  <SpecOptionField
                    id="pe-spec-articulation"
                    label={SPEC_LABELS.articulation}
                    field="articulation"
                    value={form.specs.articulation}
                    onChange={(value) => setSpec("articulation", value)}
                  />
                  <TriField
                    id="pe-spec-batteries"
                    label={SPEC_LABELS.batteriesRequired}
                    value={form.specs.batteriesRequired}
                    onChange={(value) => setSpec("batteriesRequired", value)}
                  />
                  <SpecOptionField
                    id="pe-spec-batterytype"
                    label={SPEC_LABELS.batteryType}
                    field="batteryType"
                    value={form.specs.batteryType}
                    onChange={(value) => setSpec("batteryType", value)}
                  />
                  <TriField
                    id="pe-spec-collectible"
                    label={SPEC_LABELS.collectible}
                    value={form.specs.collectible}
                    onChange={(value) => setSpec("collectible", value)}
                  />
                </div>
                <p className="mt-2 text-xs leading-snug text-gray-400">
                  «Возраст до» дополняет «Возраст от» из блока «Цена и наличие» — на
                  витрине выйдет «от 3 до 13 лет»
                </p>
              </SpecGroup>

              {/* Повод и гарантия */}
              <SpecGroup title="Повод и гарантия">
                <div className="grid gap-4 sm:grid-cols-2">
                  <SpecOptionListField
                    id="pe-spec-occasion"
                    label={SPEC_LABELS.occasion}
                    field="occasion"
                    value={form.specs.occasion}
                    onChange={(value) => setSpec("occasion", value)}
                  />
                  <SpecOptionField
                    id="pe-spec-warranty"
                    label={SPEC_LABELS.warranty}
                    field="warranty"
                    value={form.specs.warranty}
                    onChange={(value) => setSpec("warranty", value)}
                  />
                </div>
              </SpecGroup>

              {/* Габариты и вес: имперские и метрические единицы; правка
                  имперского поля пересчитывает метрическое и наоборот */}
              <SpecGroup title="Габариты и вес" alwaysShowEmpty>
                <div className="grid gap-4 sm:grid-cols-3">
                  <SpecField
                    id="pe-spec-heightin"
                    label="Высота, дюймы"
                    value={form.specs.heightIn}
                    onChange={(value) => setDimension("height", "in", value)}
                    placeholder="24"
                    numeric
                    maxLength={7}
                  />
                  <SpecField
                    id="pe-spec-heightcm"
                    label="Высота, см"
                    value={form.specs.heightCm}
                    onChange={(value) => setDimension("height", "cm", value)}
                    placeholder="61"
                    numeric
                    maxLength={7}
                  />
                  <div aria-hidden="true" />
                  <SpecField
                    id="pe-spec-widthin"
                    label="Ширина, дюймы"
                    value={form.specs.widthIn}
                    onChange={(value) => setDimension("width", "in", value)}
                    placeholder="8"
                    numeric
                    maxLength={7}
                  />
                  <SpecField
                    id="pe-spec-widthcm"
                    label="Ширина, см"
                    value={form.specs.widthCm}
                    onChange={(value) => setDimension("width", "cm", value)}
                    placeholder="20,3"
                    numeric
                    maxLength={7}
                  />
                  <div aria-hidden="true" />
                  <SpecField
                    id="pe-spec-depthin"
                    label="Глубина, дюймы"
                    value={form.specs.depthIn}
                    onChange={(value) => setDimension("depth", "in", value)}
                    placeholder="6"
                    numeric
                    maxLength={7}
                  />
                  <SpecField
                    id="pe-spec-depthcm"
                    label="Глубина, см"
                    value={form.specs.depthCm}
                    onChange={(value) => setDimension("depth", "cm", value)}
                    placeholder="15,2"
                    numeric
                    maxLength={7}
                  />
                  <div aria-hidden="true" />
                  <SpecField
                    id="pe-spec-weightlb"
                    label="Вес, фунты"
                    value={form.specs.weightLb}
                    onChange={(value) => setWeight("weightLb", value)}
                    placeholder="1"
                    numeric
                    maxLength={7}
                  />
                  <SpecField
                    id="pe-spec-weightoz"
                    label="Вес, унции"
                    value={form.specs.weightOz}
                    onChange={(value) => setWeight("weightOz", value)}
                    placeholder="2"
                    numeric
                    maxLength={6}
                  />
                  <SpecField
                    id="pe-spec-weightkg"
                    label="Вес, кг"
                    value={form.specs.weightKg}
                    onChange={(value) => setWeight("weightKg", value)}
                    placeholder="0,45"
                    numeric
                    maxLength={7}
                  />
                </div>
                <p className="mt-2 text-xs leading-snug text-gray-400">
                  Заполните имперские поля (дюймы, фунты) — метрические посчитаются
                  сами. На витрине показываются только сантиметры и килограммы
                </p>
              </SpecGroup>

              {/* Особенности: построчно — буллеты в аккордеоне «Детали» */}
              <div>
                <Label htmlFor="pe-spec-highlights">{SPEC_LABELS.highlights}</Label>
                <Textarea
                  id="pe-spec-highlights"
                  rows={4}
                  value={form.specs.highlights}
                  onChange={(e) => setSpec("highlights", e.target.value)}
                  placeholder={"Глазки открываются и закрываются\nВ наборе расчёска и аксессуары"}
                  className="mt-1.5 resize-y"
                  maxLength={3000}
                />
                <p className="mt-1.5 text-xs leading-snug text-gray-400">
                  По одному пункту на строку — показываются буллетами в разделе
                  «Особенности» на странице товара
                </p>
              </div>
            </CardContent>
          </Card>

          <Card className="py-0">
            <span id="pf-codes" className="block" />
            <Accordion type="single" collapsible>
              <AccordionItem value="codes" className="border-none">
                <AccordionTrigger className="px-6 py-4 hover:no-underline">
                  <div className="text-left">
                    <CardTitle className="text-base">Коды площадок</CardTitle>
                    <CardDescription>
                      Служебные коды маркетплейсов. На витрине не показываются
                    </CardDescription>
                  </div>
                </AccordionTrigger>
                <AccordionContent className="px-6">
              <div className="grid gap-4 sm:grid-cols-2">
                <SpecField
                  id="pe-code-amazon"
                  label="Amazon · ASIN"
                  value={form.sourceCodes.amazon}
                  onChange={(value) => setCode("amazon", value)}
                  placeholder="B08XXXXXXX"
                  maxLength={32}
                />
                <SpecField
                  id="pe-code-target"
                  label="Target · TCIN/DPCI"
                  value={form.sourceCodes.target}
                  onChange={(value) => setCode("target", value)}
                  placeholder="091-47-0001"
                  maxLength={32}
                />
                <SpecField
                  id="pe-code-walmart"
                  label="Walmart · ID товара"
                  value={form.sourceCodes.walmart}
                  onChange={(value) => setCode("walmart", value)}
                  placeholder="55480142"
                  maxLength={32}
                />
                <SpecField
                  id="pe-code-mattel"
                  label="Mattel · артикул"
                  value={form.sourceCodes.mattel}
                  onChange={(value) => setCode("mattel", value)}
                  placeholder="HKT36"
                  maxLength={32}
                />
                <SpecField
                  id="pe-code-upc"
                  label="UPC / EAN"
                  value={form.sourceCodes.upc}
                  onChange={(value) => setCode("upc", value)}
                  placeholder="887961757413"
                  numeric
                  maxLength={14}
                />
              </div>
                <SpecField
                  id="pe-code-sku"
                  label="SKU производителя"
                  value={form.sourceCodes.sku}
                  onChange={(value) => setCode("sku", value)}
                  placeholder="DL023A"
                  maxLength={32}
                />
                </AccordionContent>
              </AccordionItem>
            </Accordion>
          </Card>
        </div>

        {/* Правый сайдбар (десктоп): предпросмотр + показ на витрине + сохранение */}
        <aside className="space-y-5 lg:sticky lg:top-[68px]">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Готовность к публикации</CardTitle>
            </CardHeader>
            <CardContent>
              <div
                className="h-2 w-full overflow-hidden rounded-full bg-gray-100"
                role="progressbar"
                aria-valuenow={readinessPercent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Готовность к публикации"
              >
                <div
                  className="h-full rounded-full bg-[#CC0000] transition-all"
                  style={{ width: `${readinessPercent}%` }}
                />
              </div>
              <ul className="mt-3 space-y-1.5 text-sm">
                {readinessChecks.map((check) => (
                  <li key={check.label} className="flex items-start gap-2">
                    <span
                      aria-hidden="true"
                      className={check.ok ? "text-emerald-600" : "text-amber-600"}
                    >
                      {check.ok ? "✓" : "⚠"}
                    </span>
                    <span className={check.ok ? "text-gray-600" : "font-semibold text-amber-700"}>
                      {check.label}
                    </span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Как выглядит на витрине</CardTitle>
              <CardDescription>Живой предпросмотр карточки товара</CardDescription>
            </CardHeader>
            <CardContent>
              {previewProduct ? (
                <ProductCard
                  product={previewProduct}
                  onOpen={() => {}}
                  onAdd={() => {}}
                  canAdd={false}
                />
              ) : (
                <div className="flex aspect-square w-full max-w-[220px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-gray-300 bg-[#F9F9F9] text-center">
                  <ImageOff className="size-8 text-gray-300" aria-hidden="true" />
                  <p className="max-w-[180px] text-xs text-gray-400">
                    Добавьте фото — здесь появится предпросмотр карточки
                  </p>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <Accordion type="single" collapsible>
              <AccordionItem value="showcase" className="border-none">
                <AccordionTrigger className="px-6 py-4 hover:no-underline">
                  <CardTitle className="text-base">Показ на витрине</CardTitle>
                </AccordionTrigger>
                <AccordionContent className="px-6">
                  <div className="flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-gray-900">Хиты продаж</p>
                      <p className="mt-0.5 text-xs text-gray-500">Товар попадёт в карусель на главной</p>
                    </div>
                    <Switch
                      checked={form.featured}
                      onCheckedChange={(value) => set("featured", value)}
                      aria-label="Показывать в хитах продаж"
                    />
                  </div>
                  <p className="mt-4 text-xs text-gray-400">
                    Товар сразу виден в каталоге и по прямой ссылке. Slug генерируется из названия
                    автоматически.
                  </p>
                </AccordionContent>
              </AccordionItem>
            </Accordion>
          </Card>

          {/* Кнопки сайдбара — только десктоп (на мобильных липкая нижняя панель) */}
        </aside>
      </div>

      {/* Мобильная липкая панель сохранения: на телефоне «Сохранить» всегда под рукой */}
      <div className="fixed inset-x-0 bottom-0 z-40 flex gap-3 border-t border-gray-200 bg-white/95 p-3 backdrop-blur lg:hidden">
        <Button
          type="button"
          variant="outline"
          onClick={requestBack}
          disabled={saving}
          className="h-12 flex-1 rounded-full"
        >
          Отмена
        </Button>
        <Button
          type="button"
          onClick={() => void handleSave()}
          disabled={saving || collecting}
          className="h-12 flex-[2] rounded-full bg-[#CC0000] text-white hover:bg-[#A80000]"
        >
          {saving ? "Сохраняем…" : "Сохранить"}
        </Button>
      </div>

      {/* Подтверждение публикации черновика */}
      <AlertDialog
        open={confirmPublish}
        onOpenChange={(open) => !open && setConfirmPublish(false)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Опубликовать товар?</AlertDialogTitle>
            <AlertDialogDescription>
              Товар станет виден на витрине. Публикация не меняет цену, ссылку
              источника и другие поля карточки.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void handlePublish()}
              className="bg-[#CC0000] text-white hover:bg-[#A80000]"
            >
              Опубликовать
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Уход с несохранёнными изменениями */}
      <AlertDialog open={confirmLeave} onOpenChange={(open) => !open && setConfirmLeave(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Уйти без сохранения?</AlertDialogTitle>
            <AlertDialogDescription>
              У товара есть несохранённые изменения — они будут потеряны, если покинуть страницу.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Остаться</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmLeave(false);
                setDirty(false);
                onBack();
              }}
              className="bg-[#CC0000] text-white hover:bg-[#A80000]"
            >
              Уйти
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      </VisibleSpecFieldsProvider>
    </div>
  );
}

/**
 * Мультивыбор значений справочника (например, «Аксессуары»): чекбоксы в
 * раскрывающемся блоке, выбранные хранятся через запятую в строковом поле.
 */
