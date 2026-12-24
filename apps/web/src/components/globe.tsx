import "server-only";

import { geoContains, geoDistance, geoGraticule10, geoOrthographic, geoPath } from "d3-geo";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import world from "world-atlas/countries-110m.json";

import type { WorldPlace } from "@/db/schema";

// Natural Earth 1:110m country outlines (public domain), drawn on the server.
const topo = world as unknown as Topology<{ countries: GeometryCollection<{ name: string }> }>;
const COUNTRIES = (feature(topo, topo.objects.countries) as FeatureCollection<Geometry, { name: string }>).features;
const INDIA = COUNTRIES.find((c) => c.properties.name === "India");

/** Where to look: the middle of the places (fine for places within one region). */
function centre(places: WorldPlace[]): [number, number] {
  const r = Math.PI / 180;
  let x = 0, y = 0, z = 0;
  for (const p of places) {
    x += Math.cos(p.lat * r) * Math.cos(p.lon * r);
    y += Math.cos(p.lat * r) * Math.sin(p.lon * r);
    z += Math.sin(p.lat * r);
  }
  return [Math.atan2(y, x) / r, Math.atan2(z, Math.hypot(x, y)) / r];
}

/**
 * A globe turned to face the story: the country it happened in lit up, a pin for each place,
 * and India outlined (when it's on this side) so "how far away is this?" answers itself.
 */
export function Globe({
  places,
  size = 320,
  labels = true,
  id,
  className,
}: {
  places: WorldPlace[];
  size?: number;
  labels?: boolean;
  id: string; // unique per page, for the gradient ids
  className?: string;
}) {
  const pts = places.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
  const [lon, lat] = pts.length ? centre(pts) : [77.2, 20];
  // Tilt only part-way to the latitude: a little of the pole stays visible, which reads as a globe.
  const projection = geoOrthographic()
    .rotate([-lon, -lat * 0.75])
    .translate([size / 2, size / 2])
    .scale(size / 2 - 2)
    .precision(0.5);
  const path = geoPath(projection);
  const visible = (p: { lon: number; lat: number }) => geoDistance([p.lon, p.lat], [lon, lat * 0.75]) < Math.PI / 2 - 0.05;
  const lit = new Set(
    COUNTRIES.filter((c) => pts.some((p) => geoContains(c as Feature, [p.lon, p.lat]))).map((c) => c.properties.name),
  );
  const indiaLit = lit.has("India");
  const indiaShown = INDIA && !indiaLit && geoDistance([78.9, 21], [lon, lat * 0.75]) < Math.PI / 2 - 0.2;
  const indiaLabel = indiaShown ? projection([78.9, 23]) : null;

  // Pins, and labels only where they fit: close places (Riyadh, Jeddah, Sanaa) would print over
  // each other, so a label that would overlap one already placed is left off. The pin stays,
  // and the list beside the globe names every place.
  const boxes: { x0: number; x1: number; y0: number; y1: number }[] = [];
  const pins = pts.filter(visible).flatMap((p) => {
    const xy = projection([p.lon, p.lat]);
    if (!xy) return [];
    const [x, y] = xy;
    const right = x < size * 0.62;
    const w = p.name.length * 6.4 + 4;
    const box = right ? { x0: x + 8, x1: x + 10 + w, y0: y - 8, y1: y + 7 } : { x0: x - 10 - w, x1: x - 8, y0: y - 8, y1: y + 7 };
    const fits = labels && !boxes.some((b) => b.x0 < box.x1 && box.x0 < b.x1 && b.y0 < box.y1 && box.y0 < b.y1);
    if (fits) boxes.push(box);
    return [{ p, x, y, right, label: fits }];
  });

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      className={className}
      role="img"
      aria-label={pts.length ? `Map: ${pts.map((p) => p.name).join(", ")}` : "Map"}
    >
      <defs>
        <radialGradient id={`${id}-sea`} cx="38%" cy="32%" r="75%">
          <stop offset="0%" stopColor="var(--globe-sea-light, #2a2350)" />
          <stop offset="60%" stopColor="var(--globe-sea, #15112a)" />
          <stop offset="100%" stopColor="var(--globe-sea-edge, #0b0910)" />
        </radialGradient>
        <radialGradient id={`${id}-shine`} cx="35%" cy="28%" r="60%">
          <stop offset="0%" stopColor="rgb(255 255 255 / 0.10)" />
          <stop offset="100%" stopColor="rgb(255 255 255 / 0)" />
        </radialGradient>
      </defs>
      <path d={path({ type: "Sphere" }) ?? ""} fill={`url(#${id}-sea)`} />
      <path d={path(geoGraticule10()) ?? ""} fill="none" stroke="var(--globe-grid, rgb(255 255 255 / 0.05))" strokeWidth={0.6} />
      {COUNTRIES.map((c) => {
        const on = lit.has(c.properties.name);
        return (
          <path
            key={c.properties.name}
            d={path(c) ?? ""}
            fill={on ? "var(--globe-lit, rgb(244 184 96 / 0.55))" : "var(--globe-land, rgb(255 255 255 / 0.075))"}
            stroke={on ? "var(--globe-pin, #f4b860)" : "var(--globe-coast, rgb(255 255 255 / 0.14))"}
            strokeWidth={on ? 1 : 0.5}
          />
        );
      })}
      {indiaShown && INDIA && (
        <path d={path(INDIA) ?? ""} fill="var(--globe-india, rgb(185 166 232 / 0.16))" stroke="var(--globe-india-edge, #b9a6e8)" strokeWidth={0.9} strokeDasharray="2.5 2" />
      )}
      <path d={path({ type: "Sphere" }) ?? ""} fill={`url(#${id}-shine)`} stroke="var(--globe-coast, rgb(255 255 255 / 0.12))" />
      {pins.map(({ p, x, y, right, label }) => {
        return (
          <g key={p.name}>
            <circle cx={x} cy={y} r={size > 200 ? 9 : 5} fill="var(--globe-halo, rgb(244 184 96 / 0.25))" />
            <circle cx={x} cy={y} r={size > 200 ? 4 : 2.6} fill="var(--globe-pin, #f4b860)" stroke="var(--globe-ink, #0b0910)" strokeWidth={1.5} />
            {label && (
              <text
                x={x + (right ? 10 : -10)}
                y={y + 4}
                textAnchor={right ? "start" : "end"}
                className="fill-[var(--text-primary)] text-[11px] font-semibold"
                stroke="var(--globe-ink, #0b0910)"
                strokeWidth={3}
                paintOrder="stroke"
              >
                {p.name}
              </text>
            )}
          </g>
        );
      })}
      {labels && indiaLabel && (
        <text
          x={indiaLabel[0]}
          y={indiaLabel[1]}
          textAnchor="middle"
          className="fill-[var(--globe-india-edge,#cbbcf0)] text-[10px] font-medium"
          stroke="var(--globe-ink, #0b0910)"
          strokeWidth={3}
          paintOrder="stroke"
        >
          India
        </text>
      )}
    </svg>
  );
}
