/**
 * Chart series colors, validated with the dataviz palette checker on the white
 * surface (lightness band, chroma, CVD and normal-vision separation all pass;
 * amber is below 3:1 contrast, so every chart ships a legend and a table view).
 * Kept in sync with --color-series-* in app/globals.css.
 */
export const SERIES = {
  teal: "#0f9b8e",
  indigo: "#3b5bdb",
  amber: "#f2a600",
  /** Status color: failures only, never a general series. */
  critical: "#d93f3f",
  /** Neutral for "other" buckets. */
  neutral: "#a3abbd",
} as const;
