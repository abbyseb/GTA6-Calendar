"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { GeoJSONSource, Map as MapLibreMap, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

import { focusBounds, isMissionsResponse, missionsSignature, type MissionsResponse } from "@/lib/calendar";
import { isPlacesResponse, type PlaceHit } from "@/lib/geocode";
import type { CreateResponse } from "@/lib/newMission";
import { CATEGORIES, CITY_VIEW, COMPLETED, HOME, MISSIONS, type Mission, type MissionCategory } from "@/lib/events";
import { isObj, str } from "@/lib/google";
import { distanceKm, formatWhen } from "@/lib/format";
import { missionMapStyle, ROUTE_COLOR } from "@/lib/mapStyle";
import { CameraHint, CameraPad, type CameraMove } from "./CameraPad";
import { Icon } from "./icons";
import { MissionCard } from "./MissionCard";
import { MissionPassed } from "./MissionPassed";
import { NewMissionForm } from "./NewMissionForm";
import { DRAFT_SVG, HOME_SVG, pinSvg } from "./pin";
import { Toast } from "./Toast";
import { useAlerts, type Alert } from "./useAlerts";

const TOUR_MS = 3600;
const HIDE_DELAY_MS = 220;
const NOTICE_MS = 3200;
const TOAST_MS = 12_000;
const PASSED_MS = 2600;
/** How long a completed mission stays on the map before it disappears. */
const DONE_VISIBLE_MS = 24 * 60 * 60 * 1000;
const ALERTS_KEY = "mm-alerts";

// The saved alerts choice, read from localStorage without a mismatch against the server render.
const watchAlerts = (cb: () => void) => {
  window.addEventListener(ALERTS_KEY, cb);
  return () => window.removeEventListener(ALERTS_KEY, cb);
};
function savedAlerts(): boolean {
  try {
    return window.localStorage.getItem(ALERTS_KEY) === "1";
  } catch {
    return false;
  }
}
const SIDEBAR_W = 232;
const MAX_PITCH = 70;
// Camera speeds while a control is held, per second.
const ROTATE_DPS = 75;
const TILT_DPS = 40;
const PAN_PXPS = 450;
const ZOOM_PS = 1.2;
/** A quick tap still moves the camera a visible amount. */
const MIN_HOLD_MS = 180;
/** With reduced motion there is no gliding: each press jumps by this many seconds of movement. */
const REDUCED_STEP_S = 0.4;

const AUTH_ERRORS: Record<string, string> = {
  access_denied: "Sign-in cancelled",
  calendar_scope_denied: "Tick the calendar box on Google's screen to show your events",
  not_configured: "Google sign-in isn't set up yet (see README)",
};

/** Reads a failed Google sign-in (?auth_error=...) once, and tidies it out of the URL. */
function takeAuthError(): string {
  const url = new URL(window.location.href);
  const err = url.searchParams.get("auth_error");
  if (!err) return "";
  url.searchParams.delete("auth_error");
  window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  return AUTH_ERRORS[err] ?? "Google sign-in failed. Try again.";
}

/** Shortcuts for the 3D camera, active only in 3D view. */
const CAMERA_KEYS: Record<string, CameraMove> = {
  arrowup: "panUp",
  arrowdown: "panDown",
  arrowleft: "panLeft",
  arrowright: "panRight",
  q: "rotateLeft",
  e: "rotateRight",
  w: "tiltUp",
  s: "tiltDown",
  "=": "zoomIn",
  "+": "zoomIn",
  "-": "zoomOut",
  "0": "reset",
};

/** Room left for the sidebar when framing the map, so pins don't sit under it. */
const sidePad = () => (window.innerWidth > 700 ? SIDEBAR_W : 0);

export default function MissionMap() {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const libRef = useRef<typeof import("maplibre-gl") | null>(null);
  const homeMarkerRef = useRef<Marker | null>(null);
  const markersRef = useRef<Map<string, Marker>>(new Map());
  const cardRef = useRef<HTMLElement>(null);
  const hideTimer = useRef<number>(0);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pinned, setPinned] = useState(false);
  const [destId, setDestId] = useState<string | null>(null);
  const [openCats, setOpenCats] = useState<Record<MissionCategory | "done", boolean>>({ main: true, side: false, other: false, done: false });
  const [sideOpen, setSideOpen] = useState(false);
  const [touring, setTouring] = useState(false);
  const [tourIndex, setTourIndex] = useState(0);
  const [is3d, setIs3d] = useState(false);
  const [street, setStreet] = useState("");
  const [clock, setClock] = useState("--:--");
  const [notice, setNotice] = useState("");
  const [mapReady, setMapReady] = useState(false);
  const [data, setData] = useState<MissionsResponse | null>(null);
  const [loadKey, setLoadKey] = useState(0);
  const [here, setHere] = useState<[number, number] | null>(null);
  const [unplacedOpen, setUnplacedOpen] = useState(false);
  const [composing, setComposing] = useState(false);
  const [picking, setPicking] = useState(false);
  const [draftPlace, setDraftPlace] = useState<PlaceHit | null>(null);
  const [placeBusy, setPlaceBusy] = useState(false);
  const savedOn = useSyncExternalStore(watchAlerts, savedAlerts, () => false);
  /** This visit's choice, which wins over the saved one so alerts still work when storage is blocked. */
  const [chosen, setChosen] = useState<boolean | null>(null);
  const alertsOn = chosen ?? savedOn;
  const [toast, setToast] = useState<Alert | null>(null);
  const [passed, setPassed] = useState<{ title: string; n: number } | null>(null);
  /** The mission whose card is asking whether to tell its guests before completing it. */
  const [confirmId, setConfirmId] = useState<string | null>(null);
  /** Completed sample missions, kept in memory only: demo mode has no calendar to save to. */
  const [demoDone, setDemoDone] = useState<Record<string, number>>({});
  /** Re-read every minute, so completed missions disappear while the page is open. */
  const [nowMs, setNowMs] = useState(() => Date.now());
  /** Set before a data update that shouldn't re-frame the map (a background refresh, a tick). */
  const skipFrameRef = useRef(false);
  const dataRef = useRef<MissionsResponse | null>(null);
  const draftMarkerRef = useRef<Marker | null>(null);
  /** Set while the user is choosing a spot for a new mission; the map's click handler calls it. */
  const pickRef = useRef<((at: [number, number]) => void) | null>(null);

  const signedIn = data?.status === "ok";
  // Sample events only when signed out; a signed-in user never sees made-up events.
  const allMissions = useMemo<Mission[]>(
    () =>
      data?.status === "ok"
        ? data.missions
        : data?.status === "demo"
          ? MISSIONS.map((m) => (demoDone[m.id] ? { ...m, done: true, doneAt: demoDone[m.id] } : m))
          : [],
    [data, demoDone],
  );
  // Completed missions go a day after they were done. The list only changes when one goes,
  // so the pins aren't rebuilt every minute. Ones marked before the time was saved stay until their event ends.
  const expiredKey = allMissions.filter((m) => m.done && m.doneAt && nowMs - m.doneAt > DONE_VISIBLE_MS).map((m) => m.id).join("|");
  const missions = useMemo(() => {
    if (!expiredKey) return allMissions;
    const gone = new Set(expiredKey.split("|"));
    return allMissions.filter((m) => !gone.has(m.id));
  }, [allMissions, expiredKey]);
  const unplaced = data?.status === "ok" ? data.unplaced : [];
  const byId = useCallback((id: string) => missions.find((m) => m.id === id), [missions]);
  const selected = selectedId ? byId(selectedId) ?? null : null;
  const dest = destId ? byId(destId) ?? null : null;
  // Demo mode starts from Martin Place; a real user starts from where they are, if they share it.
  const origin = signedIn ? here : data?.status === "demo" ? HOME : null;
  const tourList = useMemo(() => {
    const open = missions.filter((m) => !m.done);
    const main = open.filter((m) => m.category === "main");
    return main.length > 0 ? main : open;
  }, [missions]);
  const bounds = useMemo(() => (signedIn ? focusBounds(missions.map((m) => m.coords)) : null), [signedIn, missions]);

  const flash = useCallback((text: string) => {
    setNotice(text);
    window.setTimeout(() => setNotice((n) => (n === text ? "" : n)), NOTICE_MS);
  }, []);
  const signInRef = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    dataRef.current = data;
  }, [data]);
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), TOAST_MS);
    return () => window.clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    if (!passed) return;
    const t = window.setTimeout(() => setPassed(null), PASSED_MS);
    return () => window.clearTimeout(t);
  }, [passed]);

  // ----- load the signed-in user's events, or demo mode -----
  useEffect(() => {
    const ctrl = new AbortController();
    fetch("/api/missions", { signal: ctrl.signal, cache: "no-store" })
      .then((r) => r.json())
      .then((body: unknown) => {
        if (!isMissionsResponse(body)) return setData({ status: "error", message: "Couldn't load your calendar" });
        setData(body);
        const message = takeAuthError() || (body.status === "demo" ? body.notice : "");
        if (message) flash(message);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setData({ status: "error", message: "Couldn't load your calendar" });
      });
    return () => ctrl.abort();
  }, [loadKey, flash]);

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

  // Latest "pinned" value for the marker handlers, which are attached when the pins are made.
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
    (m: Mission) => {
      const map = mapRef.current;
      if (!map) return;
      map.flyTo({
        center: m.coords,
        zoom: Math.max(map.getZoom(), 14.2),
        padding: { left: sidePad(), top: 0, right: 0, bottom: 0 },
        duration: 1200,
        essential: false,
      });
      openCard(m.id, true);
    },
    [openCard],
  );

  /** Frames the user's events, or the city for demo mode and empty calendars. */
  const frame = useCallback(
    (duration: number) => {
      const map = mapRef.current;
      if (!map) return;
      if (bounds) {
        map.fitBounds(bounds, {
          padding: { top: 70, bottom: 70, left: sidePad() + 50, right: 90 },
          maxZoom: 14,
          pitch: 0,
          bearing: 0,
          duration,
        });
      } else {
        map.flyTo({ center: CITY_VIEW.center, zoom: CITY_VIEW.zoom, pitch: 0, bearing: 0, duration });
      }
    },
    [bounds],
  );

  // ----- map setup, once per mount -----
  useEffect(() => {
    let cancelled = false;
    let map: MapLibreMap | null = null;

    (async () => {
      const maplibre = await import("maplibre-gl");
      if (cancelled || !containerRef.current) return;
      libRef.current = maplibre;
      maplibre.setWorkerUrl(new URL(`/maplibre-gl-worker.mjs?v=${maplibre.getVersion()}`, window.location.href).href);

      map = new maplibre.Map({
        container: containerRef.current,
        style: missionMapStyle,
        center: CITY_VIEW.center,
        zoom: CITY_VIEW.zoom,
        minZoom: 9,
        maxZoom: 19,
        maxPitch: MAX_PITCH,
        attributionControl: false,
      });
      map.addControl(
        // The tile source supplies the OpenFreeMap / OpenMapTiles / OpenStreetMap credits.
        new maplibre.AttributionControl({ compact: true }),
        "bottom-right",
      );
      mapRef.current = map;
      setMapReady(true);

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

      map.on("click", (ev) => {
        if (pickRef.current) return pickRef.current([ev.lngLat.lng, ev.lngLat.lat]);
        setPinned(false);
        setSelectedId(null);
      });
    })();

    return () => {
      cancelled = true;
      map?.remove();
      mapRef.current = null;
      homeMarkerRef.current = null;
      setMapReady(false);
    };
  }, []);

  // ----- mission pins, replaced whenever the set of missions changes -----
  useEffect(() => {
    const map = mapRef.current;
    const maplibre = libRef.current;
    if (!mapReady || !map || !maplibre) return;
    const markers = markersRef.current;
    for (const m of missions) {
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
      markers.set(m.id, new maplibre.Marker({ element: el, anchor: "bottom" }).setLngLat(m.coords).addTo(map));
    }
    return () => {
      markers.forEach((marker) => marker.remove());
      markers.clear();
    };
  }, [mapReady, missions, openCard, scheduleHide]);

  // ----- frame the events once they arrive -----
  useEffect(() => {
    if (skipFrameRef.current) {
      skipFrameRef.current = false;
      return;
    }
    if (mapReady && data) frame(1000);
  }, [mapReady, data, frame]);

  // ----- "you are here" marker -----
  useEffect(() => {
    const map = mapRef.current;
    const maplibre = libRef.current;
    if (!mapReady || !map || !maplibre) return;
    if (!origin) {
      homeMarkerRef.current?.remove();
      return;
    }
    if (!homeMarkerRef.current) {
      const el = document.createElement("div");
      el.className = "home-marker";
      el.innerHTML = HOME_SVG;
      homeMarkerRef.current = new maplibre.Marker({ element: el });
    }
    homeMarkerRef.current.setLngLat(origin).addTo(map);
  }, [mapReady, origin]);

  // ----- highlight the active and destination pins -----
  useEffect(() => {
    markersRef.current.forEach((marker, id) => {
      const el = marker.getElement();
      el.classList.toggle("on", id === selectedId);
      el.classList.toggle("dest", id === destId);
      el.classList.toggle("done", !!missions.find((m) => m.id === id)?.done);
    });
  }, [selectedId, destId, missions]);

  // ----- destination route (straight line for now; real routing comes later) -----
  useEffect(() => {
    const map = mapRef.current;
    const apply = () => {
      const src = map?.getSource("route") as GeoJSONSource | undefined;
      if (!src) return;
      src.setData({
        type: "FeatureCollection",
        features:
          dest && origin
            ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [origin, dest.coords] } }]
            : [],
      });
    };
    if (map?.isStyleLoaded()) apply();
    else map?.once("load", apply);
  }, [dest, origin]);

  const toggleDestination = useCallback(
    (m: Mission) => {
      if (destId === m.id) return setDestId(null);
      setDestId(m.id);
      if (!signedIn || here || !("geolocation" in navigator)) return;
      navigator.geolocation.getCurrentPosition(
        (pos) => setHere([pos.coords.longitude, pos.coords.latitude]),
        () => flash("Share your location to draw the route"),
        { maximumAge: 300_000, timeout: 10_000 },
      );
    },
    [destId, signedIn, here, flash],
  );

  // ----- 3D view -----
  useEffect(() => {
    mapRef.current?.easeTo({ pitch: is3d ? 60 : 0, bearing: is3d ? -20 : 0, duration: 800 });
  }, [is3d]);

  /** Moves the camera for `dt` seconds of the held controls. Pans move in screen directions,
   *  so they stay intuitive however the map is rotated. */
  const stepCamera = useCallback((held: CameraMove[], dt: number) => {
    const map = mapRef.current;
    if (!map) return;
    let bearing = 0;
    let pitch = 0;
    let zoom = 0;
    let x = 0;
    let y = 0;
    for (const move of held) {
      if (move === "rotateLeft") bearing -= ROTATE_DPS;
      else if (move === "rotateRight") bearing += ROTATE_DPS;
      else if (move === "tiltUp") pitch += TILT_DPS;
      else if (move === "tiltDown") pitch -= TILT_DPS;
      else if (move === "zoomIn") zoom += ZOOM_PS;
      else if (move === "zoomOut") zoom -= ZOOM_PS;
      else if (move === "panUp") y -= PAN_PXPS;
      else if (move === "panDown") y += PAN_PXPS;
      else if (move === "panLeft") x -= PAN_PXPS;
      else if (move === "panRight") x += PAN_PXPS;
    }
    map.jumpTo({
      bearing: map.getBearing() + bearing * dt,
      pitch: Math.min(MAX_PITCH, Math.max(0, map.getPitch() + pitch * dt)),
      zoom: map.getZoom() + zoom * dt,
    });
    if (x || y) map.panBy([x * dt, y * dt], { animate: false });
  }, []);

  // One frame loop moves the camera for as long as any control is held: stacking short
  // animations, one per key repeat, stutters because each restarts from a half-finished one.
  const heldRef = useRef<Map<CameraMove, number>>(new Map());
  const frameRef = useRef(0);
  const holdCamera = useCallback(
    (move: CameraMove, down: boolean) => {
      const map = mapRef.current;
      const held = heldRef.current;
      if (!map) return;
      if (move === "reset") {
        if (down) map.easeTo({ pitch: 60, bearing: -20, duration: 500 });
        return;
      }
      if (!down) {
        const since = held.get(move);
        if (since === undefined) return;
        const rest = MIN_HOLD_MS - (performance.now() - since);
        if (rest > 0) window.setTimeout(() => held.delete(move), rest);
        else held.delete(move);
        return;
      }
      if (held.has(move)) return;
      map.stop();
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return stepCamera([move], REDUCED_STEP_S);
      held.set(move, performance.now());
      if (frameRef.current) return;
      let last = performance.now();
      const tick = (now: number) => {
        if (held.size === 0) {
          frameRef.current = 0;
          return;
        }
        // Capped, so a stalled tab doesn't fling the camera when it wakes.
        stepCamera([...held.keys()], Math.min(0.05, (now - last) / 1000));
        last = now;
        frameRef.current = requestAnimationFrame(tick);
      };
      frameRef.current = requestAnimationFrame(tick);
    },
    [stepCamera],
  );

  // Letting go of everything when 3D view closes, the tab loses focus, or the page goes away.
  useEffect(() => {
    const held = heldRef.current;
    const releaseAll = () => held.clear();
    if (!is3d) releaseAll();
    window.addEventListener("blur", releaseAll);
    return () => {
      window.removeEventListener("blur", releaseAll);
      releaseAll();
      cancelAnimationFrame(frameRef.current);
      frameRef.current = 0;
    };
  }, [is3d]);

  // ----- tour through main missions -----
  useEffect(() => {
    if (!touring || tourList.length === 0) return;
    let i = 0;
    const step = () => {
      const m = tourList[i % tourList.length];
      i += 1;
      setTourIndex(((i - 1) % tourList.length) + 1);
      flyToMission(m);
    };
    step();
    const t = window.setInterval(step, TOUR_MS);
    return () => window.clearInterval(t);
  }, [touring, tourList, flyToMission]);

  const recenter = useCallback(() => {
    setTouring(false);
    closeCard();
    setIs3d(false);
    frame(1000);
  }, [closeCard, frame]);

  const comingSoon = useCallback(() => flash("Saved places are coming next"), [flash]);

  // ----- new missions -----
  const startMission = useCallback(() => {
    if (data?.status !== "ok") {
      return flash(data?.status === "demo" && data.configured ? "Sign in with Google (G) to create missions" : "Sign in to create missions");
    }
    setTouring(false);
    closeCard();
    setSideOpen(false);
    setComposing(true);
  }, [data, flash, closeCard]);

  const stopMission = useCallback(() => {
    setComposing(false);
    setPicking(false);
    setDraftPlace(null);
  }, []);

  /** Names the spot the user clicked or dragged to, keeping the exact point even if no name is found. */
  const placeAt = useCallback(async (at: [number, number]) => {
    const bare: PlaceHit = { place: "Dropped pin", address: `${at[1].toFixed(5)}, ${at[0].toFixed(5)}`, coords: at };
    setDraftPlace(bare);
    setPlaceBusy(true);
    try {
      const r = await fetch(`/api/places?at=1&lon=${at[0]}&lat=${at[1]}`);
      const body: unknown = await r.json();
      const hit = isPlacesResponse(body) && body.status === "ok" ? body.places[0] : undefined;
      // A later click may have moved the pin while this lookup was out.
      if (hit) setDraftPlace((cur) => (cur && cur.coords === at ? hit : cur));
    } catch {
      // The bare pin still saves; it just has no street name.
    } finally {
      setPlaceBusy(false);
    }
  }, []);

  useEffect(() => {
    pickRef.current = picking
      ? (at) => {
          setPicking(false);
          void placeAt(at);
        }
      : null;
    const canvas = mapRef.current?.getCanvas();
    if (canvas) canvas.style.cursor = picking ? "crosshair" : "";
  }, [picking, placeAt]);

  // Draft pin for the new mission's place; drag it to fine-tune.
  useEffect(() => {
    const map = mapRef.current;
    const maplibre = libRef.current;
    if (!mapReady || !map || !maplibre) return;
    if (!composing || !draftPlace) {
      draftMarkerRef.current?.remove();
      return;
    }
    if (!draftMarkerRef.current) {
      const el = document.createElement("div");
      el.className = "draft-pin";
      el.innerHTML = DRAFT_SVG;
      const marker = new maplibre.Marker({ element: el, anchor: "bottom", draggable: true });
      marker.on("dragend", () => {
        const p = marker.getLngLat();
        void placeAt([p.lng, p.lat]);
      });
      draftMarkerRef.current = marker;
    }
    draftMarkerRef.current.setLngLat(draftPlace.coords).addTo(map);
    const pad = window.innerWidth > 700 ? { left: sidePad(), right: 420, top: 60, bottom: 60 } : { left: 0, right: 0, top: 60, bottom: window.innerHeight * 0.5 };
    if (!map.getBounds().contains(draftPlace.coords)) map.easeTo({ center: draftPlace.coords, padding: pad, duration: 700 });
  }, [mapReady, composing, draftPlace, placeAt]);

  const nearCentre = useCallback((): [number, number] | null => {
    const c = mapRef.current?.getCenter();
    return c ? [c.lng, c.lat] : null;
  }, []);

  // ----- completing missions -----
  const canComplete = useCallback(
    (m: Mission) =>
      data?.status === "demo" || (data?.status === "ok" && data.canWrite && data.calendars.some((c) => c.id === m.calendarId)),
    [data],
  );

  /** Sets a mission's done flag on screen, without re-framing the map. */
  const applyDone = useCallback((id: string, done: boolean, told = false) => {
    if (dataRef.current?.status !== "ok") return setDemoDone((d) => ({ ...d, [id]: done ? Date.now() : 0 }));
    skipFrameRef.current = true;
    setData((d) =>
      d?.status === "ok"
        ? { ...d, missions: d.missions.map((m) => (m.id === id ? { ...m, done: done || undefined, doneAt: done ? Date.now() : undefined, told: told || m.told } : m)) }
        : d,
    );
  }, []);

  const toggleDone = useCallback(
    (m: Mission, tell = false) => {
      const next = !m.done;
      applyDone(m.id, next);
      if (next) setPassed((p) => ({ title: m.title, n: (p?.n ?? 0) + 1 }));
      if (dataRef.current?.status !== "ok") return;
      const undo = (message: string) => {
        applyDone(m.id, !next);
        if (next) setPassed(null);
        flash(message);
      };
      fetch("/api/missions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ calendarId: m.calendarId, eventId: m.eventId, done: next, notify: next && tell }),
      })
        .then(async (r) => {
          const body: unknown = await r.json().catch(() => null);
          if (r.ok) {
            if (next && tell) {
              applyDone(m.id, true, true);
              flash(`Completed · ${(m.tell ?? []).length === 1 ? "1 guest" : `${m.tell?.length ?? 0} guests`} will get an update from Google`);
            }
            return;
          }
          undo((isObj(body) && str(body, "message")) || "Couldn't save that. Try again in a moment.");
        })
        .catch(() => undo("Couldn't save that. Check your connection."));
    },
    [applyDone, flash],
  );

  /** Completing a mission whose guests could be told asks first; anything else completes at once. */
  const requestDone = useCallback(
    (m: Mission) => {
      if (!m.done && !m.told && m.tell && m.tell.length > 0 && dataRef.current?.status === "ok") setConfirmId(m.id);
      else toggleDone(m);
    },
    [toggleDone],
  );
  const confirming = !!selected && confirmId === selected.id && !selected.done;

  // ----- alerts for new and upcoming missions, while the page is open -----
  const pollMissions = useCallback(async (): Promise<Mission[] | null> => {
    try {
      const res = await fetch("/api/missions", { cache: "no-store" });
      const body: unknown = await res.json();
      if (!isMissionsResponse(body) || body.status !== "ok") return null;
      const prev = dataRef.current;
      // Only a real change rebuilds the pins, and it never moves the camera.
      if (!(prev?.status === "ok" && missionsSignature(prev) === missionsSignature(body))) {
        skipFrameRef.current = true;
        setData(body);
      }
      return body.missions;
    } catch {
      return null;
    }
  }, []);

  const announce = useCallback((a: Alert) => {
    setToast(a);
    // Someone looking at the page sees the toast; a system notification is for when they aren't.
    if (document.hidden && "Notification" in window && Notification.permission === "granted") {
      const n = new Notification(a.title, { body: a.body, tag: a.id });
      n.onclick = () => {
        window.focus();
        n.close();
      };
    }
  }, []);

  const { markKnown } = useAlerts({ enabled: alertsOn && signedIn, missions, poll: pollMissions, announce });

  const toggleAlerts = useCallback(async () => {
    if (!signedIn) return flash("Sign in with Google to get mission alerts");
    const on = !alertsOn;
    let allowed = false;
    if (on && "Notification" in window) {
      if (Notification.permission === "default") await Notification.requestPermission();
      allowed = Notification.permission === "granted";
    }
    setChosen(on);
    try {
      window.localStorage.setItem(ALERTS_KEY, on ? "1" : "0");
      window.dispatchEvent(new Event(ALERTS_KEY));
    } catch {
      // Not saved, so alerts start off next visit.
    }
    flash(
      !on
        ? "Alerts off"
        : allowed
          ? "Alerts on: new and upcoming missions will notify you"
          : "Alerts on in the app. Allow browser notifications to get them from other tabs",
    );
  }, [signedIn, alertsOn, flash]);

  const missionSaved = useCallback(
    (res: Extract<CreateResponse, { status: "ok" }>) => {
      stopMission();
      // Made by the user themselves, so not something to announce back to them.
      if (res.mission) markKnown(res.mission.id);
      if (res.unplaced) markKnown(res.unplaced.id);
      setData((d) => {
        if (d?.status !== "ok") return d;
        const byTime = (a: { date: string; start: string }, b: { date: string; start: string }) =>
          (a.date + a.start).localeCompare(b.date + b.start);
        return {
          ...d,
          missions: res.mission ? [...d.missions, res.mission].sort(byTime) : d.missions,
          unplaced: res.unplaced ? [...d.unplaced, res.unplaced].sort(byTime) : d.unplaced,
        };
      });
      const sent = res.invited ? ` · ${res.invited === 1 ? "invite" : `${res.invited} invites`} sent` : "";
      flash(`Saved to Google Calendar${sent}${res.mission ? "" : " · no place, so it's under No location"}`);
      if (res.mission) {
        const m = res.mission;
        setOpenCats((o) => ({ ...o, [m.category]: true }));
        // Wait a frame so the new pin exists before the card is placed beside it.
        window.requestAnimationFrame(() => flyToMission(m));
      }
    },
    [stopMission, flash, flyToMission, markKnown],
  );

  const account = useCallback(async () => {
    if (!data) return;
    if (data.status === "demo" && !data.configured) return flash(AUTH_ERRORS.not_configured);
    if (data.status !== "ok") return signInRef.current?.click();
    setTouring(false);
    closeCard();
    setDestId(null);
    setHere(null);
    await fetch("/api/auth/signout", { method: "POST" }).catch(() => undefined);
    setData(null);
    setLoadKey((k) => k + 1);
  }, [data, flash, closeCard]);

  // ----- keyboard shortcuts -----
  const cameraKeysRef = useRef<Map<string, CameraMove>>(new Map());
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input,textarea,select") || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "escape") {
        if (confirmId) return setConfirmId(null);
        if (picking) return setPicking(false);
        if (composing) return stopMission();
        setTouring(false);
        closeCard();
      } else if (composing) return;
      else if (confirming && selected && (k === "t" || k === "c")) {
        setConfirmId(null);
        toggleDone(selected, k === "t");
      }
      else if (k === "n") {
        // Otherwise the "n" lands in the title box that the panel focuses on opening.
        e.preventDefault();
        startMission();
      }
      else if (k === "r") recenter();
      else if (k === "t") setTouring((t) => !t);
      else if (k === "v") setIs3d((v) => !v);
      else if (k === "a") void toggleAlerts();
      else if (k === "c") {
        if (selected && canComplete(selected)) requestDone(selected);
      }
      else if (is3d && CAMERA_KEYS[k]) {
        e.preventDefault();
        if (e.repeat) return;
        cameraKeysRef.current.set(e.code, CAMERA_KEYS[k]);
        holdCamera(CAMERA_KEYS[k], true);
      }
      else if (k === "p") comingSoon();
      else if (k === "g") void account();
    };
    // By physical key, because holding Shift changes what "=" reports on the way up.
    const onKeyUp = (e: KeyboardEvent) => {
      const move = cameraKeysRef.current.get(e.code);
      if (!move) return;
      cameraKeysRef.current.delete(e.code);
      holdCamera(move, false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [closeCard, recenter, comingSoon, account, picking, composing, stopMission, startMission, is3d, holdCamera, toggleAlerts, selected, canComplete, toggleDone, requestDone, confirming, confirmId]);

  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);

  // ----- clock -----
  useEffect(() => {
    const tick = () => setClock(new Date().toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit" }));
    tick();
    const t = window.setInterval(tick, 15000);
    return () => window.clearInterval(t);
  }, []);

  const grouped = useMemo(
    () => [
      ...CATEGORIES.map((c) => ({ ...c, items: missions.filter((m) => m.category === c.key && !m.done) })),
      { key: "done" as const, ...COMPLETED, items: missions.filter((m) => m.done) },
    ],
    [missions],
  );

  const waypoint = notice
    ? notice
    : dest
      ? `Waypoint: ${dest.title}${origin ? ` · ${distanceKm(origin, dest.coords).toFixed(1)} km` : ""}`
      : "";

  const status =
    data === null
      ? "Loading missions…"
      : data.status === "ok"
        ? `${data.user.name || data.user.email} · Google Calendar · next ${data.days} days` +
          (missions.length === 0 ? " · no events with a place yet" : "")
        : data.status === "error"
          ? data.message
          : "Sample events · Sydney · Dec 2026";

  return (
    <div className={`app ${composing ? "composing" : ""}`}>
      <header className="top">
        <span className="clock">{clock}</span>
        <span className="tab">Map</span>
        <span className="ctr">
          <span className="wp">{waypoint}</span>
          <span>
            {touring ? tourIndex : 0} / {tourList.length}
          </span>
        </span>
      </header>

      <div className="map-wrap">
        <div ref={containerRef} className="map" />
      </div>

      <nav className={`side ${sideOpen ? "open" : ""}`} aria-label="Missions">
        {grouped.filter((c) => c.key !== "done" || c.items.length > 0).map((c) => (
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
                        flyToMission(m);
                        if (window.innerWidth <= 700) setSideOpen(false);
                      }}
                    >
                      {m.title}
                      <small>{formatWhen(m, false)}</small>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
        {unplaced.length > 0 && (
          <div>
            <button className="cat cap" aria-expanded={unplacedOpen} onClick={() => setUnplacedOpen((o) => !o)}>
              <Icon name="clock" />
              No location
              <span className="n">{unplaced.length}</span>
            </button>
            {unplacedOpen && (
              <ul className="list">
                {unplaced.map((u) => (
                  <li key={u.id}>
                    <a href={u.url} target="_blank" rel="noopener noreferrer" title="Open in Google Calendar">
                      {u.title}
                      <small>{formatWhen({ ...u, end: u.start }, false)}</small>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <button className="add" onClick={startMission} title="New mission (N)" aria-label="New mission">
          +
        </button>
      </nav>
      {sideOpen && <button className="side-scrim" tabIndex={-1} aria-label="Close missions" onClick={() => setSideOpen(false)} />}
      <button className="sidebtn cap" aria-expanded={sideOpen} onClick={() => setSideOpen((o) => !o)}>
        {sideOpen ? "Close" : "Missions"} {!sideOpen && <span className="pink">{missions.length}</span>}
      </button>

      {is3d && !composing && (
        <>
          <CameraHint />
          <CameraPad onHold={holdCamera} />
        </>
      )}

      <div className="keys cap">
        <button onClick={startMission}>
          New mission <kbd>N</kbd>
        </button>
        <button className="opt" onClick={comingSoon} title="Saved places (coming soon)">
          Add location <kbd>P</kbd>
        </button>
        <button onClick={recenter}>
          Recenter <kbd>R</kbd>
        </button>
        <button className={is3d ? "act" : ""} onClick={() => setIs3d((v) => !v)}>
          3D view <kbd>V</kbd>
        </button>
        <button
          className={alertsOn && signedIn ? "act" : ""}
          onClick={() => void toggleAlerts()}
          aria-pressed={alertsOn && signedIn}
          title="Notify me about new and upcoming missions"
        >
          Alerts <kbd>A</kbd>
        </button>
        <button className={touring ? "act" : ""} onClick={() => setTouring((t) => !t)}>
          {touring ? "Stop tour" : "Tour"} <kbd>T</kbd>
        </button>
        {signedIn ? (
          <button onClick={() => void account()}>
            Sign out <kbd>G</kbd>
          </button>
        ) : data?.status === "demo" && data.configured ? (
          // A plain link: sign-in is a full-page trip to Google and back.
          <a ref={signInRef} href="/api/auth/signin">
            Sign in with Google <kbd>G</kbd>
          </a>
        ) : (
          <button onClick={() => void account()} disabled={!data || data.status === "error"}>
            Sign in with Google <kbd>G</kbd>
          </button>
        )}
      </div>

      {street && <div className="street cap">{street}</div>}
      <div className="note" role="status">
        {status}
      </div>

      {picking && (
        <div className="picking cap" role="status">
          Click the map to set the place <kbd>Esc</kbd>
        </div>
      )}

      {composing && data?.status === "ok" && (
        <NewMissionForm
          calendars={data.calendars}
          people={data.people}
          canWrite={data.canWrite}
          place={draftPlace}
          placeBusy={placeBusy}
          hidden={picking}
          onPlace={setDraftPlace}
          onPickOnMap={() => setPicking(true)}
          near={nearCentre}
          onSaved={missionSaved}
          onClose={stopMission}
        />
      )}

      <Toast
        alert={toast}
        onDismiss={() => setToast(null)}
        onOpen={(id) => {
          const m = byId(id);
          setToast(null);
          if (m) flyToMission(m);
        }}
      />
      {passed && <MissionPassed key={passed.n} title={passed.title} />}

      <MissionCard
        ref={cardRef}
        mission={selected}
        isDestination={!!selected && selected.id === destId}
        onToggleDestination={() => selected && toggleDestination(selected)}
        onToggleDone={selected && canComplete(selected) ? () => requestDone(selected) : undefined}
        confirming={confirming}
        onConfirm={(tell) => {
          setConfirmId(null);
          if (selected) toggleDone(selected, tell);
        }}
        onCancelConfirm={() => setConfirmId(null)}
        onClose={closeCard}
        onPointerEnter={() => window.clearTimeout(hideTimer.current)}
        onPointerLeave={() => {
          if (!pinned) scheduleHide();
        }}
      />
    </div>
  );
}
