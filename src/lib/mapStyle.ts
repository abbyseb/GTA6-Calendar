import type { StyleSpecification } from "maplibre-gl";

// A dark, game-HUD style for OpenStreetMap vector tiles.
// Tiles and fonts come from OpenFreeMap (https://openfreemap.org): free, no API key.
// The layers follow the OpenMapTiles schema (https://openmaptiles.org/schema/).

const C = {
  land: "#1b1d22",
  landAlt: "#202228",
  park: "#1d2b24",
  wood: "#1a2820",
  water: "#0e3a46",
  waterLine: "#145a69",
  building: "#2a2d35",
  buildingTop: "#33363f",
  road: "#30333b",
  roadMinor: "#2a2c33",
  roadMain: "#4a4e59",
  motorway: "#c48a2e",
  motorwayCase: "#6e4c18",
  rail: "#3a3d46",
  label: "#a3a3ae",
  labelStrong: "#e4e4ea",
  halo: "#111216",
  pink: "#ff4fa3",
};

const NAME = ["coalesce", ["get", "name:en"], ["get", "name:latin"], ["get", "name"]] as unknown as string;
const FONT_REG = ["Noto Sans Regular"];
const FONT_BOLD = ["Noto Sans Bold"];

const width = (stops: [number, number][]) =>
  ["interpolate", ["exponential", 1.5], ["zoom"], ...stops.flat()] as unknown as number;

export const missionMapStyle: StyleSpecification = {
  version: 8,
  name: "Mission map (dark)",
  glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  sources: {
    openmaptiles: { type: "vector", url: "https://tiles.openfreemap.org/planet" },
  },
  layers: [
    { id: "background", type: "background", paint: { "background-color": C.land } },
    {
      id: "landuse-residential",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landuse",
      filter: ["in", ["get", "class"], ["literal", ["residential", "suburb", "neighbourhood"]]],
      paint: { "fill-color": C.landAlt },
    },
    {
      id: "park",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "park",
      paint: { "fill-color": C.park },
    },
    {
      id: "landcover-green",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landcover",
      filter: ["in", ["get", "class"], ["literal", ["grass", "wood", "farmland", "wetland"]]],
      paint: { "fill-color": ["match", ["get", "class"], "wood", C.wood, C.park], "fill-opacity": 0.85 },
    },
    {
      id: "water",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "water",
      paint: { "fill-color": C.water },
    },
    {
      id: "waterway",
      type: "line",
      source: "openmaptiles",
      "source-layer": "waterway",
      paint: { "line-color": C.waterLine, "line-width": width([[10, 0.5], [16, 3]]) },
    },
    {
      id: "aeroway",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "aeroway",
      filter: ["==", ["geometry-type"], "Polygon"],
      paint: { "fill-color": C.landAlt },
    },
    {
      id: "road-minor",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      filter: ["in", ["get", "class"], ["literal", ["minor", "service", "track"]]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": C.roadMinor, "line-width": width([[12, 0.4], [14, 1.5], [18, 12]]) },
    },
    {
      id: "road-secondary",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      filter: ["in", ["get", "class"], ["literal", ["secondary", "tertiary"]]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": C.road, "line-width": width([[10, 0.6], [14, 2.5], [18, 18]]) },
    },
    {
      id: "road-primary",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      filter: ["in", ["get", "class"], ["literal", ["primary", "trunk"]]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": C.roadMain, "line-width": width([[8, 0.6], [14, 3.5], [18, 22]]) },
    },
    {
      id: "road-motorway-casing",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      filter: ["==", ["get", "class"], "motorway"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": C.motorwayCase, "line-width": width([[8, 1.5], [14, 6], [18, 28]]) },
    },
    {
      id: "road-motorway",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      filter: ["==", ["get", "class"], "motorway"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": C.motorway, "line-width": width([[8, 0.8], [14, 3.5], [18, 20]]) },
    },
    {
      id: "rail",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      filter: ["==", ["get", "class"], "rail"],
      paint: { "line-color": C.rail, "line-width": 1.2, "line-dasharray": [3, 3] },
    },
    {
      id: "ferry",
      type: "line",
      source: "openmaptiles",
      "source-layer": "transportation",
      filter: ["==", ["get", "class"], "ferry"],
      paint: { "line-color": C.waterLine, "line-width": 1, "line-dasharray": [2, 3] },
    },
    {
      id: "building-3d",
      type: "fill-extrusion",
      source: "openmaptiles",
      "source-layer": "building",
      minzoom: 14,
      paint: {
        "fill-extrusion-color": C.building,
        "fill-extrusion-height": ["coalesce", ["get", "render_height"], 6],
        "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
        "fill-extrusion-opacity": 0.85,
      },
    },
    {
      id: "water-name",
      type: "symbol",
      source: "openmaptiles",
      "source-layer": "water_name",
      layout: {
        "text-field": NAME,
        "text-font": ["Noto Sans Italic"],
        "text-size": 13,
        "text-letter-spacing": 0.1,
      },
      paint: { "text-color": "#3f8d9c", "text-halo-color": C.halo, "text-halo-width": 1 },
    },
    {
      id: "road-name",
      type: "symbol",
      source: "openmaptiles",
      "source-layer": "transportation_name",
      minzoom: 13.5,
      layout: {
        "symbol-placement": "line",
        "text-field": NAME,
        "text-font": FONT_REG,
        "text-size": ["interpolate", ["linear"], ["zoom"], 14, 10, 18, 14],
        "text-max-angle": 30,
      },
      paint: { "text-color": C.label, "text-halo-color": C.halo, "text-halo-width": 1.2 },
    },
    {
      id: "place-suburb",
      type: "symbol",
      source: "openmaptiles",
      "source-layer": "place",
      filter: ["in", ["get", "class"], ["literal", ["suburb", "neighbourhood", "quarter", "town", "village"]]],
      maxzoom: 16,
      layout: {
        "text-field": ["upcase", NAME] as unknown as string,
        "text-font": FONT_BOLD,
        "text-size": ["interpolate", ["linear"], ["zoom"], 11, 10, 15, 14],
        "text-letter-spacing": 0.12,
        "text-max-width": 8,
      },
      paint: { "text-color": C.label, "text-halo-color": C.halo, "text-halo-width": 1.5 },
    },
    {
      id: "place-city",
      type: "symbol",
      source: "openmaptiles",
      "source-layer": "place",
      filter: ["==", ["get", "class"], "city"],
      maxzoom: 12,
      layout: {
        "text-field": ["upcase", NAME] as unknown as string,
        "text-font": FONT_BOLD,
        "text-size": 18,
        "text-letter-spacing": 0.15,
      },
      paint: { "text-color": C.labelStrong, "text-halo-color": C.halo, "text-halo-width": 2 },
    },
  ],
};

export const ROUTE_COLOR = C.pink;
