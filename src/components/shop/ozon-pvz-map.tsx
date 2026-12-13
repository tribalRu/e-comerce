"use client";

// Карта ПВЗ Ozon для формы адреса.
//
// Города и точки берутся из БД сайта (/api/ozon-points), данные туда
// импортируются из официальной XLSX-выгрузки Ozon. Leaflet подключается
// динамически: на сервере (SSR) у него нет window.

import { useEffect, useRef, useState } from "react";
import { Label } from "@/components/ui/label";
import "leaflet/dist/leaflet.css";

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
  /** Полный адрес для поля формы: регион, город, адрес пункта */
  address: string;
  city: string;
  technicalName: string;
}

/** Полный адрес точки без дублирования города, если он уже в адресе. */
function fullAddress(point: OzonPoint): string {
  const parts = [point.region, point.city, point.address].filter(Boolean);
  return [...new Set(parts)].join(", ");
}

export function OzonPvzMap({
  onSelect,
}: {
  onSelect: (point: OzonSelectedPoint) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<import("leaflet").Map | null>(null);
  const layerRef = useRef<import("leaflet").LayerGroup | null>(null);
  const [leafletReady, setLeafletReady] = useState(false);
  const onSelectRef = useRef(onSelect);

  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  const [cities, setCities] = useState<{ city: string; count: number }[] | null>(null);
  const [city, setCity] = useState("");
  const [points, setPoints] = useState<OzonPoint[] | null>(null);
  const [error, setError] = useState(false);

  // Карта создаётся один раз при открытии блока
  useEffect(() => {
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
      setLeafletReady(false);
    };
  }, []);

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

  // Точки на карте: красные - точный адрес, серые - центр города
  useEffect(() => {
    if (!leafletReady || !points) return;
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
        const color = point.approx ? "#6b7280" : "#CC0000";
        const marker = L.circleMarker([point.lat, point.lon], {
          radius: 6,
          color,
          fillColor: color,
          fillOpacity: 0.85,
          weight: 1,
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
            address: fullAddress(point),
            city: point.city,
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
  }, [leafletReady, points]);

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
          Красные точки — точный адрес, серые — примерно (центр города). Нажмите на
          точку, чтобы подставить адрес.
        </p>
      )}
    </div>
  );
}
