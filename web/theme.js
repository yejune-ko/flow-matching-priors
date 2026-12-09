export const COLORS = Object.freeze({
  gaussian: "#4b5563", gmm: "#6d28d9", ink: "#18232d", paper: "#ffffff",
  accent: "#6d28d9", muted: "#52606d", line: "#d6dbe1", oracle: "#007b79",
  highVariance: "#6d28d9", highError: "#d97706", overlap: "#18232d", support: "#e8ebf0",
});

export const FONT_FAMILY = '"Noto Sans KR", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

// Shared by the variance texture and its legend; positions are fractions of
// the fixed 0–12 scale, never normalized to the current frame's maximum.
export const VARIANCE_COLOR_STOPS = Object.freeze([
  [0, "#fffdf7"], [.2, "#fff4d0"], [.33, "#f5b026"],
  [.45, "#d35b05"], [.75, "#8c2b05"], [1, "#471306"],
].map(stop => Object.freeze(stop)));
export const VARIANCE_GRADIENT = `linear-gradient(90deg, ${VARIANCE_COLOR_STOPS.map(([position, color]) => `${color} ${position * 100}%`).join(", ")})`;
