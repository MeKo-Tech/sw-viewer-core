// Densities from swXmlContents/MATERIALTREE: one <material name="database|name"> per
// material of the part, and a <configurationslist> that says which configuration uses
// which ("database|name|id").

import type { SwContainer } from "./container.ts";
import { materialName } from "./keywords.ts";
import type { SwMaterial } from "./types.ts";
import { findAll, parseXml } from "./xml.ts";

const MAX_BYTES = 16 * 1024 * 1024;
const MAX_ELEMENTS = 100_000;

export interface MaterialTree {
  /** g/cm³ by material name. */
  densities: Map<string, number>;
  /** Material name by configuration name. */
  byConfiguration: Map<string, string>;
}

/** `database|name` or `database|name|id` → `name`. */
const shortName = (raw: string | undefined) => {
  const parts = (raw ?? "").split("|");
  return materialName(parts[1] ?? parts[0]);
};

export const parseMaterialTree = (xml: Uint8Array | string): MaterialTree | undefined => {
  const root = parseXml(xml, { maxElements: MAX_ELEMENTS });
  if (!root) return;
  const densities: MaterialTree["densities"] = new Map();
  for (const m of findAll(root, "material")) {
    const name = shortName(m.attributes.name);
    const density = Number(findAll(m, "DENS")[0]?.attributes.value);
    // kg/m³; the heaviest elements stay below 23 000.
    if (name && density > 0 && density < 50_000) densities.set(name, density / 1000);
  }
  const byConfiguration: MaterialTree["byConfiguration"] = new Map();
  for (const list of findAll(root, "configurationslist")) {
    for (const c of list.children) {
      const name = shortName(c.attributes.material);
      if (c.attributes.name && name) byConfiguration.set(c.attributes.name, name);
    }
  }
  return { densities, byConfiguration };
};

export const readMaterialTree = async (c: SwContainer): Promise<MaterialTree | undefined> => {
  const entry = c.entries.find((e) => /(^|\/)MATERIALTREE$/i.test(e.name));
  if (!entry?.size || entry.size > MAX_BYTES) return;
  const bytes = await entry.read().catch(() => undefined);
  return bytes && parseMaterialTree(bytes);
};

/** Material of a configuration, as KeyWords names it or else the material tree. */
export const materialOf = (
  tree: MaterialTree | undefined,
  configuration: { name: string; material?: string } | undefined
): SwMaterial | undefined => {
  if (!configuration) return;
  const name = configuration.material ?? tree?.byConfiguration.get(configuration.name);
  if (!name) return;
  const density = tree?.densities.get(name);
  return { name, ...(density !== undefined ? { density } : {}) };
};
