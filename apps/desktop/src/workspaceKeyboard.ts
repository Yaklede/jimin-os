import { editableShortcutTarget } from "./keyboardShortcuts";

const actionable =
  'button, a[href], summary, [role="button"], [role="tab"], [role="menuitem"], [role="checkbox"], [role="switch"]';
const directions = {
  ArrowLeft: ["x", -1],
  ArrowRight: ["x", 1],
  ArrowUp: ["y", -1],
  ArrowDown: ["y", 1],
} as const;

type Direction = keyof typeof directions;
type Bounds = Pick<DOMRectReadOnly, "left" | "right" | "top" | "bottom">;

export function directionalDistance(
  origin: Bounds,
  target: Bounds,
  direction: Direction,
) {
  const [axis, sign] = directions[direction];
  const [start, end, crossStart, crossEnd] =
    axis === "x"
      ? (["left", "right", "top", "bottom"] as const)
      : (["top", "bottom", "left", "right"] as const);
  const forward =
    ((target[start] + target[end] - origin[start] - origin[end]) / 2) * sign;
  if (forward <= 2) return Infinity;
  const alignmentGap = Math.max(
    0,
    target[crossStart] - origin[crossEnd],
    origin[crossStart] - target[crossEnd],
  );
  const sideways = Math.abs(
    (target[crossStart] +
      target[crossEnd] -
      origin[crossStart] -
      origin[crossEnd]) /
      2,
  );
  const gap = Math.max(
    0,
    sign > 0 ? target[start] - origin[end] : origin[start] - target[end],
  );
  return gap + forward * 0.4 + sideways * 0.3 + alignmentGap * 3;
}

export function workspaceControlAvailable(
  control: HTMLElement | null | undefined,
): control is HTMLElement {
  if (
    !control?.isConnected ||
    control.matches(":disabled") ||
    control.closest(
      '[hidden], [inert], [aria-hidden="true"], [aria-disabled="true"]',
    )
  )
    return false;

  // Closed native details can still expose layout rects for unfocusable descendants.
  const closedDetails = "details:not([open])";
  for (
    let disclosure = control.closest(closedDetails);
    disclosure;
    disclosure = disclosure.parentElement?.closest(closedDetails) ?? null
  ) {
    if (!disclosure.querySelector(":scope > summary")?.contains(control))
      return false;
  }
  return (
    control.getClientRects().length > 0 &&
    getComputedStyle(control).visibility === "visible"
  );
}

const availableControls = (scope: ParentNode) =>
  Array.from(scope.querySelectorAll<HTMLElement>(actionable)).filter(
    (control) => control.tabIndex >= 0 && workspaceControlAvailable(control),
  );

export function navigateWorkspaceByKey(
  event: KeyboardEvent,
  shell: HTMLElement,
) {
  if (
    event.defaultPrevented ||
    event.isComposing ||
    event.key === "Process" ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey
  )
    return;
  const source = event.target instanceof HTMLElement ? event.target : null;
  if (
    !source ||
    editableShortcutTarget(source) ||
    source.closest(
      '[data-shortcut-recorder], [role="slider"], [role="combobox"], [role="radio"], [role="listbox"]',
    )
  )
    return;

  // Component-owned shortcuts run first; overlays never use background controls.
  const layer = source.closest(
    'dialog[open], [role="dialog"][aria-modal="true"], [popover], .os-mobile-more[open]',
  );
  if (!layer && !shell.contains(source)) return;
  if (!source.matches(`${actionable}, [tabindex]`)) return;
  if (event.key === "Enter" && event.repeat) {
    event.preventDefault();
    return;
  }
  if (!Object.hasOwn(directions, event.key)) return;

  const direction = event.key as Direction;
  let target: HTMLElement | undefined;
  const main = shell.querySelector<HTMLElement>(".os-content");
  if (
    main &&
    !layer &&
    ((source.closest(".os-nav") && direction === "ArrowRight") ||
      (source.closest(".os-mobile-nav") && direction === "ArrowUp"))
  ) {
    target = availableControls(main)[0];
  }

  if (!target) {
    const bounds = source.getBoundingClientRect();
    function nearestIn(scope: ParentNode) {
      let nearest = Infinity;
      let next: HTMLElement | undefined;
      for (const candidate of availableControls(scope)) {
        if (candidate === source || candidate.contains(source)) continue;
        const distance = directionalDistance(
          bounds,
          candidate.getBoundingClientRect(),
          direction,
        );
        if (distance < nearest) {
          nearest = distance;
          next = candidate;
        }
      }
      return next;
    }
    // Scroll through the page before jumping to the fixed top or bottom bars.
    const vertical = direction === "ArrowUp" || direction === "ArrowDown";
    const focusScope =
      !layer && vertical
        ? source.closest("[data-workspace-focus-scope]")
        : null;
    target =
      (focusScope ? nearestIn(focusScope) : undefined) ??
      (!layer && main && vertical && main.contains(source)
        ? nearestIn(main)
        : undefined) ??
      nearestIn(layer ?? shell);
  }

  if (
    !target &&
    !layer &&
    direction === "ArrowLeft" &&
    main?.contains(source)
  ) {
    target = Array.from(
      shell.querySelectorAll<HTMLElement>(
        '.os-nav [aria-current="page"], .os-mobile-nav [aria-current="page"]',
      ),
    ).find(workspaceControlAvailable);
  }

  if (target) {
    event.preventDefault();
    target.focus();
  }
}
