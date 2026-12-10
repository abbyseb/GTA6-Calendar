"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { GeoJSONSource, Map as MapLibreMap, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

import { CATEGORIES, CITY_VIEW, HOME, MISSIONS, type MissionCategory } from "@/lib/events";
import { distanceKm, formatDate, formatTime } from "@/lib/format";
import { missionMapStyle, ROUTE_COLOR } from "@/lib/mapStyle";
import { Icon } from "./icons";
import { MissionCard } from "./MissionCard";
import { HOME_SVG, pinSvg } from "./pin";

const TOUR_MS = 3600;
const HIDE_DELAY_MS = 220;
const MAIN = MISSIONS.filter((m) => m.category === "main");
const byId = (id: string) => MISSIONS.find((m) => m.id === id);

export default function MissionMap() {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<Map<string, Marker>>(new Map());
  const cardRef = useRef<HTMLElement>(null);
  const hideTimer = useRef<number>(0);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pinned, setPinned] = useState(false);
  const [destId, setDestId] = useState<string | null>(null);
  const [openCats, setOpenCats] = useState<Record<MissionCategory, boolean>>({ main: true, side: false, other: false });
  const [sideOpen, setSideOpen] = useState(false);
  const [touring, setTouring] = useState(false);
  const [tourIndex, setTourIndex] = useState(0);
  const [is3d, setIs3d] = useState(false);
  const [street, setStreet] = useState("");
  const [clock, setClock] = useState("--:--");
  const [notice, setNotice] = useState("");

  const selected = selectedId ? byId(selectedId) ?? null : null;
  const dest = destId ? byId(destId) ?? null : null;

  // ----- card placement: beside the pin on desktop, bottom sheet on phones -----
  const placeCard = useCallback(() => {
    const card = cardRef.current;
    const marker = selectedId ? markersRef.current.get(selectedId) : undefined;
    if (!card || !marker || window.innerWidth <= 700) return;
    const r = marker.getElement().getBoundingClientRect();
    const cw = card.offsetWidth;
    const ch = card.offsetHeight;
    let x = r.right + 14;
    if (x + cw > window.innerWidth - 10) x = r.left - 14 - cw;
    x = Math.max(10, x);
    const y = Math.min(Math.max(52, r.top + r.height / 2 - ch / 2), window.innerHeight - ch - 10);
    card.style.left = `${x}px`;
    card.style.top = `${y}px`;
  }, [selectedId]);

  useEffect(() => {
    placeCard();
    const map = mapRef.current;
    if (!map) return;
    map.on("move", placeCard);
    return () => {
      map.off("move", placeCard);
    };
  }, [placeCard]);

  // ----- open / close -----
  const openCard = useCallback((id: string, pin = false) => {
    window.clearTimeout(hideTimer.current);
    setSelectedId(id);
    if (pin) setPinned(true);
  }, []);

  const closeCard = useCallback(() => {
    setPinned(false);
    setSelectedId(null);
  }, []);

  // Latest "pinned" value for the marker handlers, which are attached once.
  const pinnedRef = useRef(false);
  useEffect(() => {
    pinnedRef.current = pinned;
  }, [pinned]);

  const scheduleHide = useCallback(() => {
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => {
      if (!pinnedRef.current) setSelectedId(null);
    }, HIDE_DELAY_MS);
  }, []);

  const flyToMission = useCallback(
    (id: string) => {
      const m = byId(id);
      const map = mapRef.current;
      if (!m || !map) return;
      const sidebar = window.innerWidth > 700 ? 232 : 0;
      map.flyTo({
        center: m.coords,
        zoom: Math.max(map.getZoom(), 14.2),
        padding: { left: sidebar, top: 0, right: 0, bottom: 0 },
        duration: 1200,
        essential: false,
      });
      openCard(id, true);
    },
    [openCard],
  );

  // ----- map setup (once; openCard and scheduleHide are stable) -----
  useEffect(() => {
    let cancelled = false;
    let map: MapLibreMap | null = null;
    const markers = markersRef.current;

    (async () => {
      const maplibre = await import("maplibre-gl");
      if (cancelled || !containerRef.current) return;
      maplibre.setWorkerUrl(new URL(`/maplibre-gl-worker.mjs?v=${maplibre.getVersion()}`, window.location.href).href);

      map = new maplibre.Map({
        container: containerRef.current,
        style: missionMapStyle,
        center: CITY_VIEW.center,
        zoom: CITY_VIEW.zoom,
        minZoom: 9,
        maxZoom: 19,
        maxPitch: 70,
        attributionControl: false,
      });
      map.addControl(
        new maplibre.AttributionControl({
          compact: true,
          customAttribution:
            '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
        }),
        "bottom-right",
      );
      mapRef.current = map;

      map.on("load", () => {
        map!.addSource("route", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        map!.addLayer({
          id: "route-glow",
          type: "line",
          source: "route",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": "#7a1f4f", "line-width": 10, "line-opacity": 0.45 },
        });
        map!.addLayer({
          id: "route-line",
          type: "line",
          source: "route",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": ROUTE_COLOR, "line-width": 4, "line-dasharray": [2, 1.4] },
        });
      });

      // Street name under the map's centre, like the game's location readout.
      const readStreet = () => {
        if (!map || map.getZoom() < 14) return setStreet("");
        const c = map.project(map.getCenter());
        const hits = map.queryRenderedFeatures(
          [
            [c.x - 30, c.y - 30],
            [c.x + 30, c.y + 30],
          ],
          { layers: ["road-minor", "road-secondary", "road-primary", "road-motorway"] },
        );
        const named = hits.find((f) => f.properties?.name);
        setStreet((named?.properties?.["name:en"] as string) || (named?.properties?.name as string) || "");
      };
      map.on("moveend", readStreet);
      map.on("idle", readStreet);

      // "You are here" marker.
      const home = document.createElement("div");
      home.className = "home-marker";
      home.innerHTML = HOME_SVG;
      new maplibre.Marker({ element: home }).setLngLat(HOME).addTo(map);

      // Mission pins.
      for (const m of MISSIONS) {
        const el = document.createElement("button");
        el.type = "button";
        el.className = `pin pin-${m.category}`;
        el.setAttribute("aria-label", m.title);
        el.innerHTML = pinSvg(m);
        el.addEventListener("pointerenter", (ev) => {
          if (ev.pointerType === "mouse" && !pinnedRef.current) openCard(m.id);
        });
        el.addEventListener("pointerleave", (ev) => {
          if (ev.pointerType === "mouse" && !pinnedRef.current) scheduleHide();
        });
        el.addEventListener("click", (ev) => {
          ev.stopPropagation();
          setTouring(false);
          openCard(m.id, true);
        });
        const marker = new maplibre.Marker({ element: el, anchor: "bottom" }).setLngLat(m.coords).addTo(map);
        markers.set(m.id, marker);
      }

      map.on("click", () => {
        setPinned(false);
        setSelectedId(null);
      });
    })();

    return () => {
      cancelled = true;
      markers.clear();
      map?.remove();
      mapRef.current = null;
    };
  }, [openCard, scheduleHide]);

  // ----- highlight the active and destination pins -----
  useEffect(() => {
    markersRef.current.forEach((marker, id) => {
      const el = marker.getElement();
      el.classList.toggle("on", id === selectedId);
      el.classList.toggle("dest", id === destId);
    });
  }, [selectedId, destId]);

  // ----- destination route (straight line for now; real routing comes later) -----
  useEffect(() => {
    const map = mapRef.current;
    const apply = () => {
      const src = map?.getSource("route") as GeoJSONSource | undefined;
      if (!src) return;
      src.setData({
        type: "FeatureCollection",
        features: dest
          ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [HOME, dest.coords] } }]
          : [],
      });
    };
    if (map?.isStyleLoaded()) apply();
    else map?.once("load", apply);
  }, [dest]);

  // ----- 3D view -----
  useEffect(() => {
    mapRef.current?.easeTo({ pitch: is3d ? 60 : 0, bearing: is3d ? -20 : 0, duration: 800 });
  }, [is3d]);

  // ----- tour through main missions -----
  useEffect(() => {
    if (!touring) return;
    let i = 0;
    const step = () => {
      const m = MAIN[i % MAIN.length];
      i += 1;
      setTourIndex(((i - 1) % MAIN.length) + 1);
      flyToMission(m.id);
    };
    step();
    const t = window.setInterval(step, TOUR_MS);
    return () => window.clearInterval(t);
  }, [touring, flyToMission]);

  const recenter = useCallback(() => {
    setTouring(false);
    closeCard();
    setIs3d(false);
    mapRef.current?.flyTo({ center: CITY_VIEW.center, zoom: CITY_VIEW.zoom, pitch: 0, bearing: 0, duration: 1000 });
  }, [closeCard]);

  const comingSoon = useCallback(() => {
    setNotice("Add a place is coming next");
    window.setTimeout(() => setNotice(""), 2200);
  }, []);

  // ----- keyboard shortcuts -----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input,textarea,select") || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "escape") {
        setTouring(false);
        closeCard();
      } else if (k === "r") recenter();
      else if (k === "t") setTouring((t) => !t);
      else if (k === "v") setIs3d((v) => !v);
      else if (k === "p") comingSoon();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [closeCard, recenter, comingSoon]);

  // ----- clock -----
  useEffect(() => {
    const tick = () => setClock(new Date().toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit" }));
    tick();
    const t = window.setInterval(tick, 15000);
    return () => window.clearInterval(t);
  }, []);

  const grouped = useMemo(
    () => CATEGORIES.map((c) => ({ ...c, items: MISSIONS.filter((m) => m.category === c.key) })),
    [],
  );

  const waypoint = dest ? `Waypoint: ${dest.title} · ${distanceKm(HOME, dest.coords).toFixed(1)} km` : notice;

  return (
    <div className="app">
      <header className="top">
        <span className="clock">{clock}</span>
        <span className="tab">Map</span>
        <span className="ctr">
          <span className="wp">{waypoint}</span>
          <span>
            {touring ? tourIndex : 0} / {MAIN.length}
          </span>
        </span>
      </header>

      <div className="map-wrap">
        <div ref={containerRef} className="map" />
      </div>

      <nav className={`side ${sideOpen ? "open" : ""}`} aria-label="Missions">
        {grouped.map((c) => (
          <div key={c.key}>
            <button
              className="cat cap"
              aria-expanded={openCats[c.key]}
              onClick={() => setOpenCats((o) => ({ ...o, [c.key]: !o[c.key] }))}
            >
              <Icon name={c.icon} />
              {c.name}
              <span className="n">{c.items.length}</span>
            </button>
            {openCats[c.key] && (
              <ul className="list">
                {c.items.map((m) => (
                  <li key={m.id}>
                    <button
                      className={m.id === selectedId ? "on" : ""}
                      onClick={() => {
                        setTouring(false);
                        flyToMission(m.id);
                        if (window.innerWidth <= 700) setSideOpen(false);
                      }}
                    >
                      {m.title}
                      <small>
                        {formatDate(m.date)} · {formatTime(m.start)}
                      </small>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
        <button className="add" onClick={comingSoon} title="Add a place (coming soon)" aria-label="Add a place">
          +
        </button>
      </nav>
      {!sideOpen && (
        <button className="sidebtn cap" aria-expanded={false} onClick={() => setSideOpen(true)}>
          Missions <span className="pink">{MISSIONS.length}</span>
        </button>
      )}

      <div className="keys cap">
        <button className="opt" onClick={comingSoon} title="Add a place (coming soon)">
          Add location <kbd>P</kbd>
        </button>
        <button onClick={recenter}>
          Recenter <kbd>R</kbd>
        </button>
        <button className={is3d ? "act" : ""} onClick={() => setIs3d((v) => !v)}>
          3D view <kbd>V</kbd>
        </button>
        <button className={touring ? "act" : ""} onClick={() => setTouring((t) => !t)}>
          {touring ? "Stop tour" : "Tour"} <kbd>T</kbd>
        </button>
      </div>

      {street && <div className="street cap">{street}</div>}
      <div className="note">Sample events · Sydney · Dec 2026</div>

      <MissionCard
        ref={cardRef}
        mission={selected}
        isDestination={!!selected && selected.id === destId}
        onToggleDestination={() => selected && setDestId((d) => (d === selected.id ? null : selected.id))}
        onClose={closeCard}
        onPointerEnter={() => window.clearTimeout(hideTimer.current)}
        onPointerLeave={() => {
          if (!pinned) scheduleHide();
        }}
      />
    </div>
  );
}
