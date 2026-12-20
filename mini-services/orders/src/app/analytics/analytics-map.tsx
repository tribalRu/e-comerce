"use client";

// Карта доставок аналитики: кружки в местах доставки, радиус - число заказов.
// Leaflet грузится динамически, на сервере он не нужен.

import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";

export interface MapPoint {
  place: string;
  count: number;
  lat: number;
  lon: number;
}

const ACCENT = "#CC0000";

export function AnalyticsMap({ points }: { points: MapPoint[] }) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;
    let map: import("leaflet").Map | null = null;

    void (async () => {
      const L = await import("leaflet");
      if (cancelled || !containerRef.current) return;
      map = L.map(containerRef.current).setView([55.75, 37.62], 4);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);

      const bounds: [number, number][] = [];
      for (const point of points) {
        bounds.push([point.lat, point.lon]);
        const circle = L.circleMarker([point.lat, point.lon], {
          radius: 8 + Math.min(point.count, 12) * 2,
          color: ACCENT,
          weight: 2,
          fillColor: ACCENT,
          fillOpacity: 0.35,
        }).addTo(map);
        // DOM вместо HTML-строки: адрес заказа не должен стать разметкой
        const popup = document.createElement("div");
        popup.textContent = `${point.place}: заказов ${point.count}`;
        circle.bindPopup(popup);
      }

      if (bounds.length === 1) map.setView(bounds[0], 10);
      else if (bounds.length > 1) map.fitBounds(bounds, { padding: [30, 30], maxZoom: 10 });
      // Контейнер мог ещё не устояться по размеру
      setTimeout(() => map?.invalidateSize(), 0);
    })();

    return () => {
      cancelled = true;
      map?.remove();
      map = null;
    };
  }, [points]);

  return (
    <div
      ref={containerRef}
      style={{
        height: 360,
        borderRadius: 10,
        overflow: "hidden",
        border: "1px solid rgba(128, 128, 128, 0.3)",
      }}
    />
  );
}
