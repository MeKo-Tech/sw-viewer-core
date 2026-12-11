// Component tree of an assembly or drawing with a visibility checkbox per node.
// Unchecking a node hides its whole sub-tree; suppressed components are shown disabled.
// Sub-assemblies can be collapsed; large trees start collapsed, so only what is open
// is rendered. Optional: selecting and isolating components, and a search field.
//
// Keys on a row: up, down, Home and End move, right opens, left closes or goes to the
// parent, Space shows or hides the component, Enter selects it.

import { type CSSProperties, type KeyboardEvent, memo, type RefObject, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { componentParents, isComponentHidden, partColors, rgbCss, setComponentHidden } from "../three/components.ts";
import type { SwComponentNode, SwMesh } from "../types.ts";
import { countComponents, cx, type SwTreeRow, stopArrowKeys, treeRows } from "./helpers.ts";
import { IsolateIcon } from "./icons.tsx";
import { type DeepPartial, defaultComponentTreeLabels, mergeLabels, type SwComponentTreeLabels } from "./labels.ts";

export interface SwComponentTreeProps {
  components: readonly SwComponentNode[];
  /** Hidden component ids (see `initialHiddenComponents`). */
  hidden: readonly string[];
  onHiddenChange: (hidden: string[]) => void;
  /** Meshes, so the swatches also cover parts referenced only by meshes. */
  meshes?: readonly Pick<SwMesh, "componentId">[];
  /** Colour swatch per part (default true): the colours of the viewer's `part` colour mode. */
  swatches?: boolean;
  /** Selected component: highlighted, opened up to and scrolled into view. */
  selected?: string | null;
  /** Makes the rows selectable: a press on the name selects instead of showing or hiding; null: deselected. */
  onSelect?: (id: string | null) => void;
  /** Shows an "isolate" button per row. */
  onIsolate?: (id: string) => void;
  /** Search text (controlled; pass "" to empty the field). */
  search?: string;
  /** Shows the search field. */
  onSearchChange?: (search: string) => void;
  labels?: DeepPartial<SwComponentTreeLabels>;
  /** Show the title and summary (default true). */
  header?: boolean;
  /**
   * Sub-assemblies start collapsed when the tree has more nodes than this (default
   * 200); smaller trees start fully expanded. Either way each one can be toggled.
   */
  collapseAbove?: number;
  /**
   * Show each component's saved file path as a tooltip (default false). The path is
   * the author's local path, e.g. `C:\Users\…`, which most apps should not show.
   */
  showPaths?: boolean;
  className?: string;
}

/** Node count above which sub-assemblies start collapsed. */
export const DEFAULT_COLLAPSE_ABOVE = 200;

const NONE: ReadonlySet<string> = new Set();

/** What the rows call; the same functions on every render, so unchanged rows are skipped. */
interface RowActions {
  onToggleOpen: (id: string) => void;
  onShow: (id: string, visible: boolean) => void;
  /** Absent while rows cannot be selected. */
  onPick?: (id: string) => void;
  onIsolate?: (id: string) => void;
}

/** Texts of the rows, passed one by one: a label set merged anew is another object every time. */
type RowLabels = Pick<SwComponentTreeLabels, "toggle" | "isolate" | "expand" | "collapse" | "suppressed">;

interface RowProps extends RowActions, RowLabels, Pick<SwTreeRow, "node" | "depth" | "pos" | "size" | "open" | "context"> {
  visible: boolean;
  color?: string;
  selected: boolean;
  tabbable: boolean;
  /** Room for collapse buttons, also in rows without one. */
  canToggle: boolean;
  showPath: boolean;
}

const Row = memo(function Row(p: RowProps) {
  const { node, open } = p;
  const id = node.id;
  const checkbox = (
    <input
      type="checkbox"
      tabIndex={-1}
      checked={p.visible && !node.suppressed}
      disabled={node.suppressed}
      aria-label={p.toggle(node.name)}
      onChange={(e) => p.onShow(id, e.target.checked)}
    />
  );
  const content = (
    <>
      {p.color ? <span className="sw-swatch" style={{ background: p.color }} aria-hidden="true" /> : null}
      <span className="sw-tree-name">{node.name}</span>
      {node.suppressed ? <span className="sw-tree-note">({p.suppressed})</span> : null}
    </>
  );
  return (
    <div
      className={cx("sw-tree-node", node.kind === "assembly" && "sw-tree-assembly", node.suppressed && "sw-tree-suppressed", p.context && "sw-tree-context")}
      style={{ "--sw-depth": p.depth } as CSSProperties}
      role="treeitem"
      tabIndex={p.tabbable ? 0 : -1}
      data-id={id}
      title={p.showPath ? node.path : undefined}
      aria-label={node.suppressed ? `${node.name} (${p.suppressed})` : node.name}
      aria-level={p.depth + 1}
      aria-posinset={p.pos}
      aria-setsize={p.size}
      aria-expanded={open}
      aria-checked={node.suppressed ? undefined : p.visible}
      aria-disabled={node.suppressed || undefined}
      aria-selected={p.onPick ? p.selected : undefined}
    >
      {!p.canToggle ? null : open === undefined || p.context !== undefined ? (
        <span className="sw-tree-toggle" data-empty="" aria-hidden="true" />
      ) : (
        <button
          type="button"
          tabIndex={-1}
          className="sw-tree-toggle"
          aria-expanded={open}
          aria-label={open ? p.collapse(node.name) : p.expand(node.name)}
          onClick={() => p.onToggleOpen(id)}
        />
      )}
      {p.onPick ? (
        <>
          <label className="sw-tree-check">{checkbox}</label>
          <span className="sw-tree-row" onClick={node.suppressed ? undefined : () => p.onPick?.(id)}>
            {content}
          </span>
        </>
      ) : (
        <label className="sw-tree-row">
          {checkbox}
          {content}
        </label>
      )}
      {p.onIsolate && !node.suppressed ? (
        <button type="button" tabIndex={-1} className="sw-btn sw-btn-icon sw-tree-isolate" aria-label={p.isolate(node.name)} title={p.isolate(node.name)} onClick={() => p.onIsolate?.(id)}>
          <IsolateIcon />
        </button>
      ) : null}
    </div>
  );
});

interface RowsProps extends RowActions, RowLabels {
  treeRef: RefObject<HTMLDivElement | null>;
  title: string;
  rows: readonly SwTreeRow[];
  hidden: ReadonlySet<string>;
  parents: ReadonlyMap<string, string>;
  colors: ReadonlyMap<string, string> | null;
  selected: string | null;
  showPaths: boolean;
}

const rowId = (target: EventTarget) => (target as Element).closest<HTMLElement>("[data-id]")?.dataset.id;

/** The list itself, skipped as a whole while nothing in it changes. */
const Rows = memo(function Rows({ treeRef, title, rows, hidden, parents, colors, selected, showPaths, ...shared }: RowsProps) {
  const [focused, setFocused] = useState<string | null>(null);
  const shown = new Set(rows.map((r) => r.node.id));
  // One row takes part in the tab order: the last focused, the selected or the first one.
  const tabbable = [focused, selected].find((id) => id !== null && shown.has(id)) ?? rows[0]?.node.id;
  const canToggle = rows.some((r) => r.open !== undefined && r.context === undefined);
  const { onToggleOpen, onShow, onPick } = shared;

  const focusRow = (id: string) => treeRef.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)?.focus();

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    const id = rowId(e.target);
    const at = rows.findIndex((r) => r.node.id === id);
    if (at < 0) return;
    const { node, open, context } = rows[at];
    const collapsible = open !== undefined && context === undefined;
    // Not on a checkbox or button inside the row, which have their own use for these keys.
    const onRow = (e.target as Element).hasAttribute("data-id");
    let next: string | undefined;
    if (e.key === "ArrowDown") next = rows[at + 1]?.node.id;
    else if (e.key === "ArrowUp") next = rows[at - 1]?.node.id;
    else if (e.key === "Home") next = rows[0].node.id;
    else if (e.key === "End") next = rows[rows.length - 1].node.id;
    else if (e.key === "ArrowRight") {
      if (open) next = rows[at + 1]?.node.id;
      else if (collapsible) onToggleOpen(node.id);
    } else if (e.key === "ArrowLeft") {
      if (open && collapsible) onToggleOpen(node.id);
      else next = parents.get(node.id);
    } else if ((e.key === " " || e.key === "Enter") && onRow) {
      if (!node.suppressed) {
        if (e.key === "Enter" && onPick) onPick(node.id);
        else onShow(node.id, isComponentHidden(node.id, hidden, parents));
      }
    } else return;
    e.preventDefault();
    e.stopPropagation();
    if (next) focusRow(next);
  };

  return (
    <div ref={treeRef} className="sw-tree-list" role="tree" aria-label={title} onKeyDown={onKeyDown} onFocus={(e) => setFocused(rowId(e.target) ?? null)}>
      {rows.map(({ node, depth, pos, size, open, context }) => (
        <Row
          key={node.id}
          node={node}
          depth={depth}
          pos={pos}
          size={size}
          open={open}
          context={context}
          visible={!isComponentHidden(node.id, hidden, parents)}
          color={node.kind === "part" ? colors?.get(node.id) : undefined}
          selected={node.id === selected}
          tabbable={node.id === tabbable}
          canToggle={canToggle}
          showPath={showPaths}
          {...shared}
        />
      ))}
    </div>
  );
});

/** Scrolls the side bar, and only it, so that `row` is visible. */
const scrollToRow = (row: HTMLElement) => {
  let box = row.parentElement;
  while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
  if (!box || box === document.body || box === document.documentElement) return;
  const r = row.getBoundingClientRect();
  const b = box.getBoundingClientRect();
  if (!r.height || (r.top >= b.top && r.bottom <= b.bottom)) return;
  box.scrollTop += r.top + r.height / 2 - (b.top + b.height / 2);
};

export function SwComponentTree({
  components,
  hidden,
  onHiddenChange,
  meshes,
  swatches = true,
  selected = null,
  onSelect,
  onIsolate,
  search,
  onSearchChange,
  labels: partial,
  header = true,
  collapseAbove = DEFAULT_COLLAPSE_ABOVE,
  showPaths = false,
  className,
}: SwComponentTreeProps) {
  const L = mergeLabels(defaultComponentTreeLabels, partial);
  const treeRef = useRef<HTMLDivElement>(null);
  const colors = useMemo(
    () => (swatches ? new Map([...partColors(components, meshes)].map(([id, c]) => [id, rgbCss(c)])) : null),
    [components, meshes, swatches],
  );
  const parents = useMemo(() => componentParents(components), [components]);
  const hiddenSet = useMemo(() => new Set(hidden), [hidden]);
  const { parts, assemblies } = useMemo(() => countComponents(components), [components]);
  const openByDefault = parts + assemblies <= collapseAbove;

  // Ids whose open state differs from the default, for the current tree only, and the
  // selection they were last opened up to. Adjusted during render.
  const [stored, setStored] = useState<{ components: readonly SwComponentNode[]; toggled: ReadonlySet<string>; revealed: string | null }>({
    components,
    toggled: NONE,
    revealed: null,
  });
  let tree = stored.components === components ? stored : { components, toggled: NONE, revealed: null };
  if (tree.revealed !== selected) {
    const toggled = new Set(tree.toggled);
    for (let id = selected === null ? undefined : parents.get(selected); id !== undefined; id = parents.get(id)) {
      if (openByDefault) toggled.delete(id);
      else toggled.add(id);
    }
    tree = { components, toggled, revealed: selected };
  }
  if (tree !== stored) setStored(tree);
  const { toggled } = tree;

  const [ownSearch, setOwnSearch] = useState("");
  const text = onSearchChange ? (search ?? ownSearch) : "";
  const deferredText = useDeferredValue(text);
  const rows = useMemo(() => treeRows(components, (id) => openByDefault !== toggled.has(id), deferredText), [components, openByDefault, toggled, deferredText]);
  const changeSearch = (value: string) => {
    setOwnSearch(value);
    onSearchChange?.(value);
  };

  // The rows' handlers stay the same for good and read what they need when called.
  const latest = useRef({ components, hidden, onHiddenChange, selected, onSelect, onIsolate });
  useEffect(() => {
    latest.current = { components, hidden, onHiddenChange, selected, onSelect, onIsolate };
  });
  const onToggleOpen = useCallback(
    (id: string) =>
      setStored((s) => {
        const ids = new Set(s.toggled);
        if (!ids.delete(id)) ids.add(id);
        return { ...s, toggled: ids };
      }),
    [],
  );
  const onShow = useCallback((id: string, visible: boolean) => {
    const l = latest.current;
    l.onHiddenChange(setComponentHidden(l.components, l.hidden, id, visible));
  }, []);
  const onPick = useCallback((id: string) => {
    const l = latest.current;
    l.onSelect?.(l.selected === id ? null : id);
  }, []);
  const isolate = useCallback((id: string) => latest.current.onIsolate?.(id), []);

  useEffect(() => {
    if (selected === null) return;
    const row = treeRef.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(selected)}"]`);
    if (row) scrollToRow(row);
  }, [selected]);

  const onSearchKey = (e: KeyboardEvent<HTMLInputElement>) => {
    stopArrowKeys(e);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      treeRef.current?.querySelector<HTMLElement>("[data-id]")?.focus();
    } else if (e.key === "Escape" && text) {
      e.preventDefault();
      e.stopPropagation();
      changeSearch("");
    }
  };

  return (
    <section className={cx("sw-tree", className)} aria-label={L.title}>
      {header ? (
        <header className="sw-section-header">
          <h3 className="sw-title">{L.title}</h3>
          <span className="sw-hint">{L.count(parts, assemblies)}</span>
          {hidden.length ? (
            <button type="button" className="sw-btn sw-btn-small" onClick={() => onHiddenChange([])}>
              {L.showAll}
            </button>
          ) : null}
        </header>
      ) : null}
      {onSearchChange ? (
        <input
          type="search"
          className="sw-input sw-tree-search"
          value={text}
          placeholder={L.search}
          aria-label={L.search}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => changeSearch(e.target.value)}
          onKeyDown={onSearchKey}
        />
      ) : null}
      {rows.length ? (
        <Rows
          treeRef={treeRef}
          title={L.title}
          rows={rows}
          hidden={hiddenSet}
          parents={parents}
          colors={colors}
          selected={selected}
          showPaths={showPaths}
          onToggleOpen={onToggleOpen}
          onShow={onShow}
          onPick={onSelect ? onPick : undefined}
          onIsolate={onIsolate ? isolate : undefined}
          toggle={L.toggle}
          isolate={L.isolate}
          expand={L.expand}
          collapse={L.collapse}
          suppressed={L.suppressed}
        />
      ) : (
        <p className="sw-hint" role="status">
          {L.noMatches}
        </p>
      )}
    </section>
  );
}
