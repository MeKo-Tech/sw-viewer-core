// What users do in the viewer, for usage analytics of the host app (`onAction`).

export type SwViewerActionType =
  | "section"
  | "edges"
  | "color-mode"
  | "display-mode"
  | "measure-mode"
  | "view"
  | "component-visibility"
  | "component-select"
  | "tree-search"
  | "sheet"
  | "sheet-zoom"
  | "pin"
  | "screenshot"
  | "fullscreen"
  | "sidebar";

/** Where the action came from: a button, the component tree, the 3D view or a key. */
export type SwViewerActionVia = "toolbar" | "tree" | "model" | "keyboard";

export interface SwViewerAction {
  type: SwViewerActionType;
  /** The setting chosen, e.g. `"xray"` or `"off"`. Never a name, an id or typed text. */
  value?: string;
  via: SwViewerActionVia;
}
