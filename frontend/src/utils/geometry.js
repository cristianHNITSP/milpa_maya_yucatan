import { PX_TO_M } from "../constants/parcels";

/**
 * Calcula área (m²) y perímetro (m) de un polígono usando la fórmula del
 * Shoelace con escala PX_TO_M.
 * @param {{ x: number, y: number }[]} pts
 * @returns {{ area: number, perim: number }}
 */
export function calcPolygon(pts) {
  if (pts.length < 3) return { area: 0, perim: 0 };

  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    area += pts[i].x * pts[j].y;
    area -= pts[j].x * pts[i].y;
  }
  area = Math.abs(area) / 2 * (PX_TO_M * PX_TO_M);

  let perim = 0;
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    const dx = (pts[j].x - pts[i].x) * PX_TO_M;
    const dy = (pts[j].y - pts[i].y) * PX_TO_M;
    perim += Math.sqrt(dx * dx + dy * dy);
  }

  return { area: Math.round(area), perim: Math.round(perim) };
}
