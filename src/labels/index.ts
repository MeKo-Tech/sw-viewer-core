// Complete UI texts in German, English and Spanish, for the `labels` prop of
// `SwViewerPanel` and its parts. Plain data: no React, no three.js.

import type { SwViewerPanelLabels } from "../react/labels.ts";
import { swLabelsDe } from "./de.ts";
import { swLabelsEn } from "./en.ts";
import { swLabelsEs } from "./es.ts";

export { swLabelsDe, swLabelsEn, swLabelsEs };
export type { SwViewerPanelLabels } from "../react/labels.ts";

/** Labels for a BCP 47 locale such as `de-DE`: German, Spanish, else English. */
export const swViewerLabels = (locale: string): SwViewerPanelLabels => {
  const language = locale.split(/[-_]/, 1)[0].toLowerCase();
  return language === "de" ? swLabelsDe : language === "es" ? swLabelsEs : swLabelsEn;
};
