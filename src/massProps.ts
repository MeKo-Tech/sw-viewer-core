// Mass properties SolidWorks saves per configuration, as the document property
// SW-MassProp-Config-<n>: 14 comma-separated numbers in SI units. Centre of mass x, y, z
// (m), volume (m³), area (m²), mass (kg), six moments of inertia and two more values.
// They can be left over from an earlier state or rounded to nothing ("0.00"), so they
// count only where volume, area and centre of mass all fit the display mesh.

import { distance } from "./geometry/linalg.ts";
import type { SwMassProps, SwModelStats } from "./types.ts";

// How far the mesh may be off, since its facets cut curved faces short. In brackets: the
// most in the samples whose values are known to be current.
/** Of the mesh's volume (0.98 %). */
const VOLUME_TOLERANCE = 0.0125;
/** Of the mesh's area (0.42 %). */
const AREA_TOLERANCE = 0.015;
/** Of the bounding box's diagonal (0.085 %). */
const CENTER_TOLERANCE = 0.0025;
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

/** The saved mass properties of a configuration, if they fit the (fresh) display mesh. */
export const massPropsOf = (
  properties: Readonly<Record<string, string>> | undefined,
  configuration: number | undefined,
  stats: SwModelStats | undefined
): SwMassProps | undefined => {
  const name = `SW-MassProp-Config-${configuration}`;
  if (!properties || configuration === undefined || !stats || !Object.hasOwn(properties, name)) return;
  const props = parseMassProps(properties[name]);
  if (!props || !stats.centroid) return;
  const fits =
    Math.abs(props.volume - stats.volume) <= VOLUME_TOLERANCE * stats.volume &&
    Math.abs(props.area - stats.area) <= AREA_TOLERANCE * stats.area &&
    distance(props.centerOfMass, stats.centroid) <= CENTER_TOLERANCE * distance(stats.bboxMin, stats.bboxMax);
  return fits ? props : undefined;
};
