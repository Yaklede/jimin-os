export type HomeAppearance = "classic" | "assistant";

const key = "jimin-os.home-appearance.v1";

export function readHomeAppearance(): HomeAppearance {
  try {
    return window.localStorage.getItem(key) === "assistant" ? "assistant" : "classic";
  } catch {
    return "classic";
  }
}

export function saveHomeAppearance(value: HomeAppearance) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Keep the choice for this session even if storage is unavailable.
  }
}
