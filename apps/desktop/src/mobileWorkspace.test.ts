import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const styles = readFileSync(
  new URL("./mobileWorkspace.css", import.meta.url),
  "utf8",
);

describe("native phone layout", () => {
  it("shares safe-area layout across web, Android and iOS, not native desktop", () => {
    expect(styles).toContain('.os-shell:not([data-platform="desktop"])');
    expect(styles).toContain(
      "--mobile-top-clearance: max(12px, var(--safe-area-top))",
    );
    expect(styles).toContain(
      "--mobile-nav-height: calc(80px + max(8px, var(--safe-area-bottom)))",
    );
    expect(styles).toMatch(
      /\[data-destination\] \{[^}]*grid-template-rows: minmax\(0, 1fr\) auto;[^}]*height: var\(--mobile-viewport-height, 100dvh\)/,
    );
    expect(styles).toMatch(
      /\[data-destination\] \.os-workspace \{[^}]*grid-row: 1;[^}]*overflow-y: auto/,
    );
  });

  it("reserves an opaque dock track, not an overlay over the scrollport", () => {
    const navigation = styles.match(
      /\.os-shell:not\(\[data-platform="desktop"\]\) \.os-mobile-nav \{([^}]+)\}/,
    )?.[1];
    expect(navigation).toContain("height: var(--mobile-nav-height)");
    expect(navigation).toContain("grid-row: 2");
    expect(navigation).toContain("position: relative");
    expect(navigation).toContain("background: var(--surface)");
    expect(navigation).not.toContain("transparent");
  });

  it("anchors More below the header and hides it on desktop", () => {
    const menu = styles.match(/\.os-mobile-more__items \{([^}]+)\}/)?.[1];
    expect(menu).toContain("top: calc(100% + 8px)");
    expect(menu).toContain("bottom: auto");
    expect(menu).toContain("calc(100vw - 32px)");
    expect(styles).toMatch(/\.os-topbar \.os-mobile-more \{\s*display: none/);
    expect(styles).toMatch(
      /\.os-topbar \{\s*position: relative;\s*z-index: 30/,
    );
  });

  it("reserves the center track for voice, with two destinations on each side", () => {
    expect(styles).toContain(
      "grid-template-columns: repeat(5, minmax(0, 1fr))",
    );
    const button = styles.match(
      /\.os-shell:not\(\[data-platform="desktop"\]\) \.os-mobile-nav \.os-nav__button \{([^}]+)\}/,
    )?.[1];
    expect(button).toContain("flex-direction: column");
    expect(button).toContain("justify-content: center");
    expect(button).toContain("font-size: 12px");
    expect(button).toContain("font-weight: 500");
    expect(button).toContain("height: 56px");
    expect(button).toContain("background: transparent");
    const microphone = styles.match(
      /\.os-shell:not\(\[data-platform="desktop"\]\) \.os-mobile-nav__assistant \{([^}]+)\}/,
    )?.[1];
    expect(microphone).toContain("width: 64px");
    expect(microphone).toContain("height: 64px");
    expect(microphone).toContain("left: 50%");
    expect(microphone).toMatch(/top: (?:0|[1-9]\d*)px/);
    expect(microphone).not.toMatch(/top: -/);
    expect(microphone).toContain("grid-row: auto");
    expect(styles).toContain("padding: 24px 8px");
    expect(styles).toMatch(/:nth-child\(4\) \{\s*grid-column: 4/);
    expect(styles).toMatch(/:nth-child\(5\) \{\s*grid-column: 5/);
    expect(styles).not.toContain(".os-mobile-nav > .os-mobile-more");
  });

  it("prevents desktop greeting motion and line heights leaking onto phones", () => {
    const greeting = styles.match(
      /\.os-shell:not\(\[data-platform="desktop"\]\) \.home-greeting \{([^}]+)\}/,
    )?.[1];
    expect(greeting).toContain("transform: none");
    expect(greeting).toContain("min-height: 0");
    expect(styles).toMatch(
      /\.os-shell:not\(\[data-platform="desktop"\]\)\s+\.home-greeting\s+:is\(h1,\s*\.home-appearance-heading > h2\)\s*\{[^}]*line-height:\s*28px;/,
    );
    expect(styles).toContain("clip-path: inset(50%)");
  });
});
