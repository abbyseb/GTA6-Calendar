"use client";

import dynamic from "next/dynamic";

// MapLibre needs the browser (WebGL, window), so the map renders only on the client.
const MissionMap = dynamic(() => import("./MissionMap"), {
  ssr: false,
  loading: () => <div className="map-loading cap">Loading map…</div>,
});

export default function MissionMapLoader() {
  return <MissionMap />;
}
