"use client";

// Карта ПВЗ Ozon для формы адреса.
//
// Города и точки берутся из БД сайта (/api/ozon-points), данные туда
// импортируются из официальной XLSX-выгрузки Ozon. Если задан
// NEXT_PUBLIC_YANDEX_MAPS_API_KEY, карта рисуется JavaScript API Яндекс.Карт,
// иначе - Leaflet/OSM. Обе библиотеки грузятся только в браузере.

import { useEffect, useRef, useState } from "react";
import { Label } from "@/components/ui/label";

interface OzonPoint {
  id: number;
  technicalName: string;
  address: string;
  city: string;
  region: string;
  hours: string;
  lat: number | null;
  lon: number | null;
  approx: boolean;
}

export interface OzonSelectedPoint {
  /** Адрес пункта без региона и города */
  address: string;
  city: string;
  region: string;
  technicalName: string;
}

/** Балун Яндекса принимает HTML - данные из файла экранируем. */
function escapeHtml(value: string): string {
  const entities: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  };
  return value.replace(/[&<>"']/g, (char) => entities[char] ?? char);
}

// Минимум типов JavaScript API Яндекс.Карт 2.1, который мы используем
interface YandexPlacemark {
  events: { add: (name: string, handler: () => void) => void };
}
interface YandexCollection {
  add: (object: unknown) => void;
  removeAll: () => void;
}
interface YandexMap {
  destroy: () => void;
  geoObjects: { add: (object: unknown) => void };
  setBounds: (
    bounds: [[number, number], [number, number]],
    options?: Record<string, unknown>,
  ) => void;
  setCenter: (center: [number, number], zoom?: number) => void;
}
interface YandexApi {
  ready: (callback: () => void) => void;
  Map: new (element: HTMLElement, state: Record<string, unknown>) => YandexMap;
  Placemark: new (
    coords: [number, number],
    properties?: Record<string, unknown>,
    options?: Record<string, unknown>,
  ) => YandexPlacemark;
  GeoObjectCollection: new () => YandexCollection;
}

declare global {
  interface Window {
    ymaps?: YandexApi;
  }
}

const YANDEX_KEY = process.env.NEXT_PUBLIC_YANDEX_MAPS_API_KEY ?? "";

export function OzonPvzMap({
  onSelect,
}: {
  onSelect: (point: OzonSelectedPoint) => void;
}) {
  // Ключ JS API есть - рисуем Яндекс.Карты, иначе бесплатный Leaflet/OSM
  const useYandex = Boolean(YANDEX_KEY);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onSelectRef = useRef(onSelect);

  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  // Leaflet
  const mapRef = useRef<import("leaflet").Map | null>(null);
  const layerRef = useRef<import("leaflet").LayerGroup | null>(null);
  const [leafletReady, setLeafletReady] = useState(false);

  // Яндекс
  const yandexMapRef = useRef<YandexMap | null>(null);
  const yandexCollectionRef = useRef<YandexCollection | null>(null);
  const [yandexReady, setYandexReady] = useState(false);

  const [cities, setCities] = useState<{ city: string; count: number }[] | null>(null);
  const [city, setCity] = useState("");
  const [points, setPoints] = useState<OzonPoint[] | null>(null);
  const [error, setError] = useState(false);

  // Leaflet создаётся один раз при открытии блока
  useEffect(() => {
    if (useYandex) return;
    let cancelled = false;
    void (async () => {
      const L = await import("leaflet");
      if (cancelled || !containerRef.current || mapRef.current) return;
      const map = L.map(containerRef.current).setView([55.75, 37.62], 9);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);
      layerRef.current = L.layerGroup().addTo(map);
      mapRef.current = map;
      // Контейнер в диалоге появляется уже видимым, но размер мог ещё не устояться
      setTimeout(() => map.invalidateSize(), 0);
      setLeafletReady(true);
    })();
    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, [useYandex]);

  // Яндекс.Карты: скрипт JavaScript API грузится один раз
  useEffect(() => {
    if (!useYandex) return;
    let cancelled = false;
    const start = () => {
      window.ymaps?.ready(() => {
        if (cancelled || !containerRef.current || yandexMapRef.current || !window.ymaps) {
          return;
        }
        const map = new window.ymaps.Map(containerRef.current, {
          center: [55.75, 37.62],
          zoom: 9,
          controls: [],
        });
        const collection = new window.ymaps.GeoObjectCollection();
        map.geoObjects.add(collection);
        yandexMapRef.current = map;
        yandexCollectionRef.current = collection;
        setYandexReady(true);
      });
    };
    if (window.ymaps) {
      start();
    } else {
      const existing = document.querySelector<HTMLScriptElement>(
        'script[src*="api-maps.yandex.ru"]',
      );
      if (existing) {
        existing.addEventListener("load", start);
      } else {
        const script = document.createElement("script");
        script.src = `https://api-maps.yandex.ru/2.1/?apikey=${encodeURIComponent(YANDEX_KEY)}&lang=ru_RU`;
        script.async = true;
        script.onload = start;
        document.head.appendChild(script);
      }
    }
    return () => {
      cancelled = true;
      yandexMapRef.current?.destroy();
      yandexMapRef.current = null;
      yandexCollectionRef.current = null;
    };
  }, [useYandex]);

  useEffect(() => {
    fetch("/api/ozon-points?cities=1")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: { cities: { city: string; count: number }[] }) => setCities(data.cities))
      .catch(() => setError(true));
  }, []);

  useEffect(() => {
    if (!city) return;
    const controller = new AbortController();
    fetch(`/api/ozon-points?city=${encodeURIComponent(city)}`, {
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: { points: OzonPoint[] }) => setPoints(data.points))
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [city]);

  // Точки Leaflet: красные - точный адрес, серые - центр города
  useEffect(() => {
    if (useYandex || !leafletReady || !points) return;
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    let cancelled = false;
    void (async () => {
      const L = await import("leaflet");
      if (cancelled || !layerRef.current) return;
      layer.clearLayers();
      const bounds: [number, number][] = [];
      for (const point of points) {
        if (point.lat === null || point.lon === null) continue;
        bounds.push([point.lat, point.lon]);
        // Иконка Ozon: синяя - точный адрес, серая - приблизительно
        const marker = L.marker([point.lat, point.lon], {
          icon: L.icon({
            iconUrl: point.approx ? "/icons/ozon-pvz-approx.svg" : "/icons/ozon-pvz.svg",
            iconSize: [28, 36],
            iconAnchor: [14, 36],
            popupAnchor: [0, -32],
          }),
        });
        // DOM вместо HTML-строки: адреса из файла не должны стать разметкой
        const popup = document.createElement("div");
        const title = document.createElement("p");
        title.className = "text-sm font-bold";
        title.textContent = point.address;
        popup.appendChild(title);
        if (point.hours) {
          const hours = document.createElement("p");
          hours.className = "text-xs text-gray-500";
          hours.textContent = `Приёмка: ${point.hours}`;
          popup.appendChild(hours);
        }
        if (point.approx) {
          const note = document.createElement("p");
          note.className = "text-xs text-amber-600";
          note.textContent = "Точное расположение не найдено — показан центр города";
          popup.appendChild(note);
        }
        marker.bindPopup(popup);
        marker.on("click", () =>
          onSelectRef.current({
            address: point.address,
            city: point.city,
            region: point.region,
            technicalName: point.technicalName,
          }),
        );
        layer.addLayer(marker);
      }
      if (bounds.length === 1) map.setView(bounds[0], 14);
      else if (bounds.length > 1) map.fitBounds(bounds, { padding: [20, 20], maxZoom: 14 });
    })();
    return () => {
      cancelled = true;
    };
  }, [useYandex, leafletReady, points]);

  // Точки Яндекс.Карт
  useEffect(() => {
    if (!useYandex || !yandexReady || !points) return;
    const ymaps = window.ymaps;
    const map = yandexMapRef.current;
    const collection = yandexCollectionRef.current;
    if (!ymaps || !map || !collection) return;
    collection.removeAll();
    const coords: [number, number][] = [];
    for (const point of points) {
      if (point.lat === null || point.lon === null) continue;
      coords.push([point.lat, point.lon]);
      const placemark = new ymaps.Placemark(
        [point.lat, point.lon],
        {
          hintContent: point.address,
          balloonContentHeader: escapeHtml(point.address),
          balloonContentBody: [
            point.hours ? `Приёмка: ${escapeHtml(point.hours)}` : "",
            point.approx
              ? "Точное расположение не найдено — показан центр города"
              : "",
          ]
            .filter(Boolean)
            .join("<br>"),
        },
        {
          iconLayout: "default#image",
          iconImageHref: point.approx ? "/icons/ozon-pvz-approx.svg" : "/icons/ozon-pvz.svg",
          iconImageSize: [28, 36],
          iconImageOffset: [-14, -36],
        },
      );
      placemark.events.add("click", () =>
        onSelectRef.current({
          address: point.address,
          city: point.city,
          region: point.region,
          technicalName: point.technicalName,
        }),
      );
      collection.add(placemark);
    }
    if (coords.length === 1) map.setCenter(coords[0], 14);
    else if (coords.length > 1) {
      map.setBounds(
        [
          [
            Math.min(...coords.map((coord) => coord[0])),
            Math.min(...coords.map((coord) => coord[1])),
          ],
          [
            Math.max(...coords.map((coord) => coord[0])),
            Math.max(...coords.map((coord) => coord[1])),
          ],
        ],
        { checkZoomRange: true, zoomMargin: 20 },
      );
    }
  }, [useYandex, yandexReady, points]);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Label htmlFor="ozon-city">Город</Label>
        <select
          id="ozon-city"
          value={city}
          onChange={(event) => {
            setCity(event.target.value);
            setPoints(null);
            setError(false);
          }}
          className="h-9 rounded-md border border-gray-300 bg-white px-3 text-base"
        >
          <option value="">Выберите город</option>
          {(cities ?? []).map((item) => (
            <option key={item.city} value={item.city}>
              {item.city} ({item.count})
            </option>
          ))}
        </select>
      </div>
      <div
        ref={containerRef}
        className="h-[320px] w-full rounded-lg border border-gray-200 bg-gray-50"
      />
      {error ? (
        <p className="text-sm text-[#A80000]">
          Не удалось загрузить точки. Попробуйте ещё раз.
        </p>
      ) : points !== null && points.length === 0 ? (
        <p className="text-sm text-gray-500">В этом городе пока нет точек на карте.</p>
      ) : (
        <p className="text-sm text-gray-500">
          Синие метки Ozon — точный адрес, серые — примерно (центр города). Нажмите
          на метку, чтобы подставить адрес.
        </p>
      )}
    </div>
  );
}
