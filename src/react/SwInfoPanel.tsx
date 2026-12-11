// Model facts: issues found in the file, size, volume, area, mass (as SolidWorks saved
// them, else computed from the mesh and an editable density), face types, material,
// configurations, features, file version and the document properties.

import { memo, useId, useMemo, useState } from "react";
import { formatNumber } from "../three/measureModel.ts";
import type { SwConfiguration, SwFaceInfo, SwFeature, SwIssue, SwParseResult } from "../types.ts";
import { cx, faceTypeCounts, featureRows, formatDecimal, massGrams, modelSize, parseDecimal, propertyRows, stopArrowKeys } from "./helpers.ts";
import { WarningIcon } from "./icons.tsx";
import { type DeepPartial, defaultInfoPanelLabels, mergeLabels, type SwInfoPanelLabels } from "./labels.ts";

const FACE_TYPES: SwFaceInfo["type"][] = ["plane", "cylinder", "cone", "sphere", "other"];

/** Features shown at first, and added by each press on "more". */
const FEATURE_PAGE = 300;

export interface SwInfoPanelProps {
  result: SwParseResult;
  fileName?: string;
  /** Density in g/cm³ (controlled). */
  density?: number;
  /**
   * Initial density when uncontrolled and the file names no material (default 7.85,
   * steel). Hide the mass with `showMass={false}`.
   */
  defaultDensity?: number;
  onDensityChange?: (density: number) => void;
  showMass?: boolean;
  /** Show the properties table (default true). */
  showProperties?: boolean;
  /** Number locale, e.g. `de-DE` (default `en-US`). */
  locale?: string;
  labels?: DeepPartial<SwInfoPanelLabels>;
  /** Show the title (default true). */
  header?: boolean;
  className?: string;
}

/** Issue texts, warnings first, without repeats. A code the labels do not know is left out. */
const issueTexts = (issues: readonly SwIssue[] | undefined, texts: SwInfoPanelLabels["issues"]) => {
  const out = new Map<string, SwIssue["severity"]>();
  for (const severity of ["warning", "info"] as const) {
    for (const i of issues ?? []) {
      const text = i.severity === severity ? (texts as Partial<typeof texts>)[i.code]?.(i.params ?? {}) : undefined;
      if (text && !out.has(text)) out.set(text, severity);
    }
  }
  return [...out];
};

const Configurations = memo(function Configurations({ list, title }: { list: readonly SwConfiguration[]; title: string }) {
  return (
    <details className="sw-props">
      <summary>
        {title} ({list.length})
      </summary>
      <ul className="sw-list">
        {list.map((c) => (
          <li key={c.id} className="sw-list-item" aria-current={c.active || undefined}>
            <span>{c.name}</span>
            {[c.material, c.description].filter((x) => x && x !== c.name).map((x, i) => (
              <span key={i} className="sw-hint">
                {x}
              </span>
            ))}
          </li>
        ))}
      </ul>
    </details>
  );
});

const Features = memo(function Features({ features, title, more }: { features: readonly SwFeature[]; title: string; more: SwInfoPanelLabels["more"] }) {
  const rows = useMemo(() => featureRows(features), [features]);
  const [limit, setLimit] = useState(FEATURE_PAGE);
  return (
    <details className="sw-props">
      <summary>
        {title} ({features.length})
      </summary>
      <ul className="sw-list">
        {rows.slice(0, limit).map(({ feature, depth }) => (
          <li key={feature.id} className="sw-list-item" style={depth ? { paddingInlineStart: `${depth * 14}px` } : undefined}>
            <span>{feature.name}</span>
            {feature.dimensions.map((d, i) => (
              <span key={i} className="sw-feature-dim" title={d.name}>
                {d.text}
              </span>
            ))}
          </li>
        ))}
      </ul>
      {rows.length > limit ? (
        <button type="button" className="sw-btn sw-btn-small" onClick={() => setLimit(limit + FEATURE_PAGE)}>
          {more(Math.min(FEATURE_PAGE, rows.length - limit))}
        </button>
      ) : null}
    </details>
  );
});

const Properties = memo(function Properties({ properties, title, locale }: { properties: Record<string, string>; title: string; locale?: string }) {
  const rows = useMemo(() => propertyRows(properties, locale), [properties, locale]);
  if (!rows.length) return null;
  return (
    <details className="sw-props">
      <summary>
        {title} ({rows.length})
      </summary>
      <table className="sw-table">
        <tbody>
          {rows.map(([k, v], i) => (
            <tr key={i}>
              <th scope="row">{k}</th>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
});

export function SwInfoPanel({
  result,
  fileName,
  density,
  defaultDensity = 7.85,
  onDensityChange,
  showMass = true,
  showProperties = true,
  locale,
  labels: partial,
  header = true,
  className,
}: SwInfoPanelProps) {
  const L = mergeLabels(defaultInfoPanelLabels, partial);
  const id = useId();
  const { stats, massProps, material, configurations, features, properties } = result;
  // What the user typed, for this file only: the next one starts with its own material.
  const [stored, setStored] = useState<{ result: SwParseResult; density: number | null; text: string | null }>({ result, density: null, text: null });
  let typed = stored;
  if (stored.result !== result) {
    typed = { result, density: null, text: null };
    setStored(typed);
  }
  const chosen = density ?? typed.density;
  const savedDensity = massProps?.mass !== undefined ? Math.round((massProps.mass / massProps.volume) * 1e6) / 1000 : undefined;
  const rho = chosen ?? material?.density ?? savedDensity ?? defaultDensity;
  const nf = (x: number, d: number) => formatNumber(x, d, locale);
  const faces = useMemo(() => {
    const counts = faceTypeCounts(result.meshes);
    return { counts, total: FACE_TYPES.reduce((s, t) => s + (counts[t] ?? 0), 0) };
  }, [result.meshes]);
  const issues = issueTexts(result.issues, L.issues);
  const hasModel = !!stats && result.meshes.length > 0;
  const configuration = configurations?.find((c) => c.active)?.name;

  const rows: [string, string][] = [];
  if (fileName) rows.push([L.file, fileName]);
  rows.push([L.kind, L.kinds[result.kind]]);
  if (configuration) rows.push([L.configuration, configuration]);
  if (material) rows.push([L.material, material.name]);
  if (stats) rows.push([L.size, `${modelSize(stats).map((x) => nf(x, 2)).join(" × ")} ${L.units.length}`]);
  const volume = massProps?.volume ?? (hasModel ? stats.volume : undefined);
  const area = massProps?.area ?? (hasModel ? stats.area : undefined);
  if (volume !== undefined) rows.push([massProps ? L.volumeExact : L.volume, `${nf(volume / 1000, 2)} ${L.units.volume}`]);
  if (area !== undefined) rows.push([massProps ? L.areaExact : L.area, `${nf(area / 100, 2)} ${L.units.area}`]);
  if (massProps) rows.push([L.centerOfMass, `${massProps.centerOfMass.map((x) => nf(x, 2)).join(" / ")} ${L.units.length}`]);
  if (faces.total) {
    const parts = FACE_TYPES.filter((t) => faces.counts[t]).map((t) => `${faces.counts[t]} ${L.faceTypes[t]}`);
    rows.push([L.faces, `${faces.total} (${parts.join(", ")})`]);
  }
  if (result.version !== undefined) rows.push([L.version, String(result.version)]);

  const massShown = showMass && volume !== undefined;
  // The saved mass holds until the user picks another density.
  const exactMass = chosen === null || chosen === undefined ? massProps?.mass : undefined;
  const hasApprox = !massProps ? volume !== undefined : massShown && exactMass === undefined;

  return (
    <section className={cx("sw-info", className)} aria-label={L.title}>
      {header ? (
        <header className="sw-section-header">
          <h3 className="sw-title">{L.title}</h3>
        </header>
      ) : null}
      {issues.length ? (
        <div role="status">
          <ul className="sw-issues">
            {issues.map(([text, severity]) => (
              <li key={text} className="sw-issue" data-severity={severity}>
                {severity === "warning" ? <WarningIcon /> : null}
                <span>{text}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <dl className="sw-kv">
        {rows.map(([k, v]) => (
          <div key={k} className="sw-kv-row">
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
        {massShown ? (
          <>
            <div className="sw-kv-row">
              <dt>
                <label htmlFor={`${id}-density`}>{L.density}</label>
              </dt>
              <dd>
                <input
                  id={`${id}-density`}
                  className="sw-input sw-input-number"
                  inputMode="decimal"
                  value={typed.text ?? formatDecimal(rho, locale)}
                  onKeyDown={stopArrowKeys}
                  onChange={(e) => {
                    const v = parseDecimal(e.target.value);
                    const valid = Number.isFinite(v) && v >= 0;
                    setStored({ result, text: e.target.value, density: valid ? v : typed.density });
                    if (valid) onDensityChange?.(v);
                  }}
                  onBlur={() => setStored((s) => ({ ...s, text: null }))}
                />{" "}
                {L.units.density}
              </dd>
            </div>
            <div className="sw-kv-row">
              <dt>{exactMass !== undefined ? L.massExact : L.mass}</dt>
              <dd>{`${nf(exactMass ?? massGrams(volume, rho), 1)} ${L.units.mass}`}</dd>
            </div>
          </>
        ) : null}
      </dl>
      {massProps ? <p className="sw-hint sw-note">{L.exactNote}</p> : null}
      {hasApprox ? <p className="sw-hint sw-note">{L.approxNote}</p> : null}
      {configurations && configurations.length > 1 ? <Configurations list={configurations} title={L.configuration} /> : null}
      {features?.length ? <Features features={features} title={L.features} more={L.more} /> : null}
      {showProperties && properties ? <Properties properties={properties} title={L.properties} locale={locale} /> : null}
    </section>
  );
}
