import {
  containerVersion,
  openSwContainer,
  readOptionalEntry,
  STREAM_LIMITS,
  type SwContainer,
} from "./container.ts";
import { readAssembly } from "./assembly.ts";
import { readDrawing } from "./drawing.ts";
import { buildBodyMesh, duplicateFaces, MAX_VERTICES, scanFaceTables } from "./displayMesh.ts";
import { type FaceId, readFaceIds } from "./faceIds.ts";
import { addIssue, addIssuesFrom } from "./issues.ts";
import { activeConfiguration, listFeatures, readKeyWords } from "./keywords.ts";
import { massPropsOf } from "./massProps.ts";
import { materialOf, readMaterialTree } from "./material.ts";
import { readContainerPreview, readLargePreview } from "./preview.ts";
import { readProperties } from "./properties.ts";
import { isMeshStale } from "./stamps.ts";
import { analyzeResult } from "./geometry/analyze.ts";
import type { SwDocumentKind, SwMesh, SwParseResult } from "./types.ts";
import { readBodyColor, readFaceColors } from "./visualProps.ts";

const documentKind = (c: SwContainer): SwDocumentKind => {
  const names = c.entries.map((e) => e.name);
  if (names.some((n) => /COMPINSTANCETREE/i.test(n))) {
    return "assembly";
  }
  if (names.some((n) => /Contents\/Config-\d+-Partition/i.test(n))) {
    return "part";
  }
  if (
    names.some((n) => /^(Contents\/Sheet|Images\/Sheet_|SheetPreviews\/)/i.test(n)) ||
    (names.includes("Contents/VBLists") && !names.includes("Contents/DisplayLists"))
  ) {
    return "drawing";
  }
  return "unknown";
};

const readOptional = async (c: SwContainer, name: string) => {
  const e = c.find(name);
  return e && e.size > 0 ? e.read() : undefined;
};

/** For everything but the geometry: what cannot be read is left out. */
const optional = async <T>(read: () => T | Promise<T>): Promise<T | undefined> => {
  try {
    return await read();
  } catch {
    return undefined;
  }
};

/** Decodes a SolidWorks file into renderable meshes plus the embedded thumbnail,
 *  with faces, edges and model stats from the geometry analysis. */
export const parseSwFile = async (bytes: Uint8Array): Promise<SwParseResult> => {
  const c = openSwContainer(bytes);
  const kind = documentKind(c);
  // One after the other: streams inflated side by side add up, and a crafted file makes
  // each as large as it may be.
  const preview = await optional(() => readContainerPreview(c, { sheets: false }));
  const properties = await optional(() => readProperties(c));
  const details = await readDetails(c, kind);
  const result: SwParseResult = {
    kind,
    version: containerVersion(c),
    meshes: [],
    preview: preview?.bytes,
    ...(preview?.type === "image/bmp" ? { previewType: preview.type } : {}),
    properties,
    warnings: [],
  };
  if (kind === "drawing") await decodeDrawing(c, result);
  else if (kind === "assembly") await decodeAssembly(c, result);
  else await decodePart(c, result);
  analyzeResult(result);
  await addDetails(c, result, details);
  return result;
};

const decodeDrawing = async (c: SwContainer, result: SwParseResult) => {
  const drawing = await readDrawing(c, MAX_VERTICES);
  addIssuesFrom(result, drawing);
  result.meshes = drawing.meshes;
  result.sheets = drawing.sheets;
  if (drawing.components) result.components = drawing.components;
  if (!drawing.meshes.length && !drawing.sheets.length) addIssue(result, "drawing-empty");
  // The bitmap shows one sheet, and nothing says which.
  const thumbnail = result.preview ?? drawing.sheets[0]?.image;
  if (drawing.sheets.length === 1 && thumbnail) {
    const large = await optional(() => readLargePreview(c, thumbnail));
    if (large) result.previewLarge = large;
  }
};

const decodeAssembly = async (c: SwContainer, result: SwParseResult) => {
  try {
    const displayLists = await readOptional(c, "Contents/DisplayLists");
    const assembly = await readAssembly(c, displayLists, MAX_VERTICES);
    result.meshes = assembly.meshes;
    if (assembly.components) result.components = assembly.components;
    addIssuesFrom(result, assembly);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    addIssue(result, "assembly-unreadable", { message });
  }
  if (!result.meshes.length) addIssue(result, result.preview ? "assembly-mesh-missing-preview" : "assembly-mesh-missing");
};

const decodePart = async (c: SwContainer, result: SwParseResult) => {
  const displayLists = await readOptional(c, "Contents/DisplayLists");
  // Throws past MAX_VERTICES while scanning, before the faces are copied.
  const scanned = displayLists ? scanFaceTables(displayLists) : [];
  const ids = displayLists ? ((await optional(() => readFaceIds(displayLists, scanned))) ?? []) : [];
  const dropped = duplicateFaces(scanned, (i) => ids[i] !== undefined);
  const kept = scanned.flatMap((_, i) => (dropped.has(i) ? [] : [i]));
  const mesh = buildBodyMesh(kept.map((i) => scanned[i]));
  if (!displayLists || !mesh?.faceRanges) {
    addIssue(result, result.preview ? "mesh-missing-preview" : "mesh-missing");
    return;
  }
  const visualStates = await readOptionalEntry(c.find("ThirdPtyStore/VisualStates"), STREAM_LIMITS.data);
  mesh.color = await optional(() => readBodyColor(visualStates ?? new Uint8Array()) ?? readBodyColor(displayLists));
  // Colors go by scanned face: a record reaches up to the next face table, kept or not.
  const colors = await optional(() => readFaceColors(displayLists, scanned));
  mesh.faceRanges.forEach((range, k) => {
    const color = colors?.get(kept[k]);
    if (color) range.color = color;
    const id: FaceId = ids[kept[k]] ?? {};
    if (id.featureId !== undefined) range.featureId = id.featureId;
    if (id.seedFeatureId !== undefined) range.seedFeatureId = id.seedFeatureId;
  });
  result.meshes = [mesh];
};

/** Ids of the features that made a face. */
const faceFeatures = (meshes: readonly SwMesh[]) => {
  const out = new Set<number>();
  for (const m of meshes) {
    for (const r of m.faceRanges ?? []) {
      for (const id of [r.featureId, r.seedFeatureId]) if (id !== undefined) out.add(id);
    }
  }
  return out;
};

/** What a part or assembly says about itself besides geometry and properties. */
const readDetails = async (c: SwContainer, kind: SwDocumentKind) => {
  if (kind === "drawing") return {};
  const keyWords = await optional(() => readKeyWords(c));
  const materials = kind === "part" ? await optional(() => readMaterialTree(c)) : undefined;
  const stale = await optional(() => isMeshStale(c));
  return { keyWords, materials, stale };
};

/** Adds features, configurations, material, mass and the age of the mesh. */
const addDetails = async (
  c: SwContainer,
  result: SwParseResult,
  { keyWords, materials, stale }: Awaited<ReturnType<typeof readDetails>>
) => {
  if (result.kind === "drawing") return;
  const isPart = result.kind === "part";
  const configurations = keyWords?.configurations ?? [];
  const active = await optional(() => activeConfiguration(c, configurations, result.properties));
  if (keyWords && isPart) result.features = listFeatures(keyWords.features, faceFeatures(result.meshes));
  if (configurations.length) result.configurations = configurations.map((x) => ({ ...x, active: x.id === active }));
  const material = isPart && materialOf(materials, configurations.find((x) => x.id === active));
  if (material) result.material = material;
  if (!result.meshes.length) return;
  if (stale) {
    addIssue(result, "stale-mesh");
    return;
  }
  const massProps = massPropsOf(result.properties, active, result.stats);
  if (massProps) result.massProps = massProps;
};
