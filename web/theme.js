export const COLORS = Object.freeze({
  gaussian: "#4b5563", gmm: "#6d28d9", ink: "#18232d", paper: "#ffffff",
  accent: "#6d28d9", muted: "#52606d", line: "#d6dbe1", oracle: "#007b79",
  highVariance: "#6d28d9", highError: "#d97706", overlap: "#18232d", support: "#e8ebf0",
});

export const FONT_FAMILY = '"Noto Sans KR", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

// Categorical map styling is independent of the continuous variance scale.
export const OVERLAP_STYLE = Object.freeze({
  variance: "#c8b9db", varianceOutline: "#765c92",
  error: "#e7c996", errorOutline: "#9d743b",
  overlap: "#34434f", overlapOutline: "#273641",
  support: "#f0f2f4", supportOutline: "#aeb7c1",
  hatch: "#f5f6f8", hatchOpacity: .34, hatchSpacing: 8, hatchWidth: .8,
});

// Shared by the variance texture and its legend; positions are fractions of
// the selected target's fixed scale, never normalized to the current frame's maximum.
export const VARIANCE_COLOR_STOPS = Object.freeze([
  [0, "#f8fcfa"], [.17, "#edf7f1"], [.28, "#b7dec9"],
  [.4, "#54ac89"], [.55, "#1c7556"], [.75, "#134b3b"], [1, "#0b2c25"],
].map(stop => Object.freeze(stop)));
export const VARIANCE_GRADIENT = `linear-gradient(90deg, ${VARIANCE_COLOR_STOPS.map(([position, color]) => `${color} ${position * 100}%`).join(", ")})`;
