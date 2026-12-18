"use client";

import { useCallback, useEffect, useRef } from "react";
import type { Mission } from "@/lib/events";
import { formatWhen } from "@/lib/format";

const POLL_MS = 60_000;
const SOON_CHECK_MS = 30_000;
const SOON_WINDOW_MS = 10 * 60_000;
const MAX_LISTED = 3;

export interface Alert {
  title: string;
  body: string;
  /** The mission to open when the alert is clicked, if it is about one. */
  id?: string;
}

interface Options {
  /** Alerts are switched on and the calendar has loaded. */
  enabled: boolean;
  missions: Mission[];
  /** Re-reads the calendar and returns the missions now on it, or null if that failed. */
  poll: () => Promise<Mission[] | null>;
  announce: (alert: Alert) => void;
}

const list = (titles: string[]) =>
  titles.slice(0, MAX_LISTED).join(", ") + (titles.length > MAX_LISTED ? ` +${titles.length - MAX_LISTED} more` : "");

/** Announces missions that appear on the calendar after alerts were switched on, and missions
 *  about to start. Runs only while the page is open: a closed tab can't be woken from here. */
export function useAlerts({ enabled, missions, poll, announce }: Options): { markKnown: (id: string) => void } {
  const latest = useRef(missions);
  useEffect(() => {
    latest.current = missions;
  }, [missions]);

  /** Ids already seen, so only missions that turn up later count as new. Null while alerts are off. */
  const known = useRef<Set<string> | null>(null);
  const reminded = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!enabled) {
      known.current = null;
      return;
    }
    known.current ??= new Set(latest.current.map((m) => m.id));
    const timer = window.setInterval(async () => {
      const next = await poll();
      const seen = known.current;
      if (!next || !seen) return;
      const fresh = next.filter((m) => !seen.has(m.id) && !m.done);
      for (const m of next) seen.add(m.id);
      if (fresh.length === 0) return;
      announce(
        fresh.length === 1
          ? { title: "New mission", body: `${fresh[0].title} · ${formatWhen(fresh[0], false)}`, id: fresh[0].id }
          : { title: `${fresh.length} new missions`, body: list(fresh.map((m) => m.title)), id: fresh[0].id },
      );
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [enabled, poll, announce]);

  useEffect(() => {
    if (!enabled) return;
    const check = () => {
      const now = Date.now();
      const due: { m: Mission; mins: number }[] = [];
      for (const m of latest.current) {
        if (m.done || m.allDay || reminded.current.has(m.id)) continue;
        const until = new Date(`${m.date}T${m.start}:00`).getTime() - now;
        if (until <= 0 || until > SOON_WINDOW_MS) continue;
        reminded.current.add(m.id);
        due.push({ m, mins: Math.max(1, Math.round(until / 60_000)) });
      }
      if (due.length === 0) return;
      const [first] = due;
      announce(
        due.length === 1
          ? { title: "Starting soon", body: `${first.m.title} · in ${first.mins} min${first.m.place ? ` · ${first.m.place}` : ""}`, id: first.m.id }
          : { title: `${due.length} missions starting soon`, body: list(due.map((d) => d.m.title)), id: first.m.id },
      );
    };
    check();
    const timer = window.setInterval(check, SOON_CHECK_MS);
    return () => window.clearInterval(timer);
  }, [enabled, announce]);

  /** For missions the user made themselves, which shouldn't be announced back to them. */
  const markKnown = useCallback((id: string) => {
    known.current?.add(id);
  }, []);
  return { markKnown };
}
