export type HomeAppearance = "classic" | "assistant";

// v2: the assistant home became the default. v1 was written on every launch, so it cannot tell
// a deliberate "classic" from an untouched install and is no longer read.
const key = "jimin-os.home-appearance.v2";

export function readHomeAppearance(): HomeAppearance {
  try {
    return window.localStorage.getItem(key) === "classic"
      ? "classic"
      : "assistant";
  } catch {
    return "assistant";
  }
}

export function saveHomeAppearance(value: HomeAppearance) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Keep the choice for this session even if storage is unavailable.
  }
}
