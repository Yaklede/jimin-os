import { describe, expect, it } from "vitest";
import { directionalDistance } from "./workspaceKeyboard";

const box = (left: number, top: number, width = 44, height = 44) => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
});

describe("workspace direction selection", () => {
  it("prefers an aligned control over a visually unrelated neighbor", () => {
    const origin = box(0, 200, 120);
    expect(directionalDistance(origin, box(10, 310), "ArrowDown")).toBeLessThan(
      directionalDistance(origin, box(210, 255), "ArrowDown"),
    );
  });

  it("does not wrap or select a control outside the requested direction", () => {
    const origin = box(200, 200);
    expect(directionalDistance(origin, box(260, 200), "ArrowLeft")).toBe(
      Infinity,
    );
    expect(directionalDistance(origin, origin, "ArrowRight")).toBe(Infinity);
    expect(
      directionalDistance(origin, box(140, 200), "ArrowLeft"),
    ).toBeLessThan(Infinity);
  });
});
