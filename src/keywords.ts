// Feature tree and configurations from the XML stream swXmlContents/KeyWords:
//
//   <Keywords Name="Bracket">
//     <Configuration id="0" Name="Default" Description="…" Material="1.4301"/>
//     <Extrusion id="31" Name="Cut-Extrude1" DissectableChildren="25"><Dimension Name="D1">10</Dimension></Extrusion>
//     <Sketch id="25" Name="Sketch2" Dissectable="true"/>
//     <Feature id="37" Name="Fillet1" Type="Fillet"/>
//   </Keywords>
//
// Names and the `Type` attribute are in the author's language, so only element names
// and structure are relied on. Elements are sorted by the id as text; by number, ids
// follow the feature tree. One junk byte can precede the XML. `KeyWords` does not say
// which configuration was saved last: swXmlContents/Features (parts) and COMPINSTANCETREE
// (assemblies) mark it with swMostRecentConfiguration="YES".

import { readOptionalEntry, STREAM_LIMITS, type SwContainer } from "./container.ts";
import type { SwConfiguration, SwFeature, SwFeatureKind } from "./types.ts";
import { decodeXmlBytes, findAll, parseXml, readAttributes, textContent } from "./xml.ts";

/** Elements read; a real part has a few hundred. */
const MAX_ELEMENTS = 100_000;
/** Features nested in one another at most; the samples nest two deep (hole, sketch). */
const MAX_NESTING = 64;

const KINDS: ReadonlyMap<string, SwFeatureKind> = new Map([
  ["Extrusion", "extrusion"],
  ["Cut", "cut"],
  ["HoleWizard", "hole"],
  ["Sketch", "sketch"],
]);
/** Elements that are no features. */
const NOT_FEATURES: ReadonlySet<string> = new Set(["Configuration", "Layer", "Note", "Sheet"]);

/** A feature as listed, with what `listFeatures` needs to tell it from the folders. */
export interface KeyWordsFeature extends SwFeature {
  /** The localised `Type`, e.g. `Fillet`. */
  type?: string;
}

export interface KeyWords {
  /** Every listed element by id, folders and planes included. */
  features: KeyWordsFeature[];
  configurations: Omit<SwConfiguration, "active">[];
}

const SYMBOLS: Readonly<Record<string, string>> = {
  "MOD-DIAM": "Ø",
  "MOD-SDIAM": "SØ",
  "MOD-DEG": "°",
  "MOD-PM": "±",
  "MOD-X": "×",
  "MOD-TIMES": "×",
  MULTIPLICATION: "×",
};

/** Display text of a dimension: `<MOD-DIAM>3.3` → `Ø3.3`. Unknown `<…>` symbols are dropped. */
export const dimensionText = (raw: string): string =>
  raw
    .replace(/<([^<>]*)>/g, (_, tag: string) => SYMBOLS[tag.trim().toUpperCase()] ?? "")
    .replace(/\s+/g, " ")
    .trim();

/** A material name, or undefined for the "Material <not specified>" placeholder. */
export const materialName = (raw: string | undefined): string | undefined => {
  const name = raw?.trim();
  return name && !/<[^<>]*>$/.test(name) ? name : undefined;
};

const idOf = (raw: string | undefined) => (raw !== undefined && /^\d{1,9}$/.test(raw) ? Number(raw) : undefined);

export const parseKeyWords = (bytes: Uint8Array): KeyWords | undefined => {
  // The junk byte is not valid UTF-8 and would hide a UTF-16 stream.
  const start = bytes.subarray(0, 16).indexOf(0x3c);
  const root = parseXml(start > 0 ? bytes.subarray(start) : bytes, { maxElements: MAX_ELEMENTS });
  if (!root) return;
  const features = new Map<number, KeyWordsFeature>();
  for (const el of root.children) {
    const id = idOf(el.attributes.id);
    const name = el.attributes.Name?.trim();
    if (!id || !name || features.has(id) || NOT_FEATURES.has(el.localName)) continue;
    const dimensions: SwFeature["dimensions"] = [];
    for (const d of el.children) {
      if (d.localName !== "Dimension") continue;
      const text = dimensionText(textContent(d));
      if (text) dimensions.push({ name: d.attributes.Name ?? "", text });
    }
    const type = el.attributes.Type?.trim();
    features.set(id, {
      id,
      name,
      kind: KINDS.get(el.localName) ?? "other",
      children: [...new Set((el.attributes.DissectableChildren ?? "").match(/\d{1,9}/g)?.map(Number))],
      dimensions,
      ...(type ? { type } : {}),
    });
  }
  const configurations = new Map<number, KeyWords["configurations"][number]>();
  for (const el of findAll(root, "Configuration")) {
    const id = idOf(el.attributes.id);
    const name = el.attributes.Name?.trim();
    if (id === undefined || !name || configurations.has(id)) continue;
    const material = materialName(el.attributes.Material);
    const description = el.attributes.Description?.trim();
    configurations.set(id, { id, name, ...(material ? { material } : {}), ...(description ? { description } : {}) });
  }
  const byId = (a: { id: number }, b: { id: number }) => a.id - b.id;
  return {
    features: [...features.values()].sort(byId),
    configurations: [...configurations.values()].sort(byId),
  };
};

/**
 * The children of each feature, for consumers that walk them recursively: only listed
 * features, no cycles, and at most `MAX_NESTING` features inside one another. A link that
 * would break this is left out, which makes its feature one of the outermost.
 */
const nestedIds = (features: readonly SwFeature[]): Map<number, number[]> => {
  const byId = new Map(features.map((f) => [f.id, f]));
  const out = new Map<number, number[]>();
  /** Levels from a feature down, itself included; 0 while its children are visited. */
  const levels = new Map<number, number>();
  for (const { id: start } of features) {
    const stack = [start];
    for (let id = stack.at(-1); id !== undefined; id = stack.at(-1)) {
      const known = levels.get(id);
      const all = known ? [] : byId.get(id)!.children;
      if (known === undefined) {
        levels.set(id, 0);
        for (const c of all) if (byId.has(c) && !levels.has(c)) stack.push(c);
        continue;
      }
      stack.pop();
      if (known > 0) continue;
      // A child still at 0 contains this feature, one without levels is not listed.
      const below = (c: number) => levels.get(c) ?? 0;
      const children = all.filter((c) => below(c) > 0 && below(c) < MAX_NESTING);
      out.set(id, children);
      levels.set(id, 1 + children.reduce((n, c) => Math.max(n, below(c)), 0));
    }
  }
  return out;
};

/**
 * The features to show: without the folders, lights, default planes and the origin every
 * part has. Nothing marks those as such. They are the ones that make no face and have no
 * dimension, and either come before the first sketch or solid feature or are named like
 * their type (a numbered `Fillet1` is not). `faceFeatures` are the ids that made a face.
 */
export const listFeatures = (all: readonly KeyWordsFeature[], faceFeatures: ReadonlySet<number>): SwFeature[] => {
  const standard = (f: KeyWordsFeature) => f.type !== undefined && f.name.startsWith(f.type) && !/\d$/.test(f.name);
  const first = all.find((f) => f.kind !== "other" && !standard(f))?.id ?? Infinity;
  const listed = all.filter(
    (f) => faceFeatures.has(f.id) || f.dimensions.length > 0 || (f.id >= first && !standard(f) && !f.name.endsWith("___EndTag___"))
  );
  const children = nestedIds(listed);
  return listed.map(({ id, name, kind, dimensions }) => ({ id, name, kind, children: children.get(id) ?? [], dimensions }));
};

/** swID of the configuration marked as most recent. Only looks at the first mark. */
export const mostRecentConfiguration = (xml: Uint8Array | string): number | undefined => {
  const text = typeof xml === "string" ? xml : decodeXmlBytes(xml);
  const mark = text.indexOf('swMostRecentConfiguration="YES"');
  const start = mark < 0 ? -1 : text.lastIndexOf("<", mark);
  if (start < 0 || !text.startsWith("<swConfiguration ", start)) return;
  const end = text.indexOf(">", mark);
  const attributes: Record<string, string> = {};
  readAttributes(text.slice(start, end < 0 ? undefined : end), "<swConfiguration ".length, attributes);
  return idOf(attributes.swID);
};

/** The KeyWords stream, also under another spelling or storage. */
export const readKeyWords = async (c: SwContainer): Promise<KeyWords | undefined> => {
  for (const e of c.entries) {
    if (!/(^|\/)KeyWords(__ZLB)?$/i.test(e.name)) continue;
    const bytes = await readOptionalEntry(e, STREAM_LIMITS.data);
    const parsed = bytes && parseKeyWords(bytes);
    if (parsed) return parsed;
  }
  return;
};

/**
 * Id of the configuration the file was saved in, which is the one its meshes show:
 * the only one, the one marked as most recent, the one SolidWorks names in its document
 * properties or the only one with a solid body.
 */
export const activeConfiguration = async (
  c: SwContainer,
  configurations: KeyWords["configurations"],
  properties: Readonly<Record<string, string>> | undefined
): Promise<number | undefined> => {
  if (configurations.length === 1) return configurations[0].id;
  const known = (id: number | undefined) => id !== undefined && (!configurations.length || configurations.some((x) => x.id === id));
  for (const name of [/(^|\/)swXmlContents\/Features$/i, /(^|\/)swXmlContents\/COMPINSTANCETREE$/i]) {
    const bytes = await readOptionalEntry(c.entries.find((e) => name.test(e.name)), STREAM_LIMITS.data);
    const id = bytes && mostRecentConfiguration(bytes);
    if (known(id)) return id;
  }
  const named = configurations.filter((x) => x.name === properties?.["SW-Configuration Name"]);
  if (named.length === 1) return named[0].id;
  const saved = new Set(c.entries.flatMap((e) => /^Contents\/Config-(\d{1,9})-Partition$/i.exec(e.name)?.[1] ?? []));
  const [id] = [...saved].map(Number);
  return saved.size === 1 && known(id) ? id : undefined;
};
