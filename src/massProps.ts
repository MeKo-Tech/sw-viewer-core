// Mass properties SolidWorks saves per configuration, as the document property
// SW-MassProp-Config-<n>: 14 comma-separated numbers in SI units. Centre of mass x, y, z
// (m), volume (m³), area (m²), mass (kg), six moments of inertia and two more values.
// They can be left over from an earlier state or rounded to nothing ("0.00"), so they
// count only where they fit the display mesh.

import type { SwMassProps, SwModelStats, Vec3 } from "./types.ts";

const VOLUME_TOLERANCE = 0.02;
/** What SolidWorks assumes (kg/m³) as long as no material is set. */
const DEFAULT_DENSITY = 1000;

/** Parses one `SW-MassProp-Config-<n>` value; the mass is left out without a material. */
export const parseMassProps = (value: string): SwMassProps | undefined => {
  if (value.length > 1000) return;
  const parts = value.split(",").map((x) => x.trim());
  const n = parts.map(Number);
  if (n.length !== 14 || !parts.every((x, i) => x !== "" && Number.isFinite(n[i]))) return;
  const [x, y, z, volume, area, mass] = n;
  if (!(volume > 0) || !(area > 0)) return;
  // The numbers are printed with 13 decimals, few digits for a tiny part.
  const hasMaterial = mass > 0 && Math.abs(mass / volume - DEFAULT_DENSITY) > DEFAULT_DENSITY * 1e-3;
  return {
    volume: volume * 1e9,
    area: area * 1e6,
    centerOfMass: [x * 1e3, y * 1e3, z * 1e3],
    ...(hasMaterial ? { mass: mass * 1e3 } : {}),
  };
};

const inside = (p: Vec3, stats: SwModelStats) => {
  // The box comes from facets, which cut curved faces a little short.
  const slack = 1e-3 + 1e-3 * Math.max(...stats.bboxMax.map((x, k) => x - stats.bboxMin[k]));
  return p.every((x, k) => x >= stats.bboxMin[k] - slack && x <= stats.bboxMax[k] + slack);
};

/** The saved mass properties of a configuration, if they fit the (fresh) display mesh. */
export const massPropsOf = (
  properties: Readonly<Record<string, string>> | undefined,
  configuration: number | undefined,
  stats: SwModelStats | undefined
): SwMassProps | undefined => {
  const name = `SW-MassProp-Config-${configuration}`;
  if (!properties || configuration === undefined || !stats || !Object.hasOwn(properties, name)) return;
  const props = parseMassProps(properties[name]);
  if (!props || Math.abs(props.volume - stats.volume) > VOLUME_TOLERANCE * stats.volume) return;
  return inside(props.centerOfMass, stats) ? props : undefined;
};
