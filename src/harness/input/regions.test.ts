import { afterEach, describe, expect, it } from "vitest";
import { isInactive, labelOf } from "./regions";
import type { ScanEntry } from "./scan-context";

/** A top-bar button the way the menu toggles are written. */
function toggle(attrs: Record<string, string>): ScanEntry {
  const el = document.createElement("button");
  el.setAttribute("aria-expanded", "false");
  el.setAttribute("aria-controls", "panel");
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.textContent = "Raj";
  return { el, group: "top" } as unknown as ScanEntry;
}

describe("labelOf for radios and checkboxes", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });
  it("uses the group name and the choice's label, not Control", () => {
    document.body.innerHTML = '<div role="group" aria-labelledby="g"><p id="g">Theme</p><label><input type="radio" name="t" />Dark</label></div><label><input id="c" type="checkbox" />Read aloud</label>';
    const radio = document.querySelector("input[type=radio]") as HTMLElement;
    const box = document.querySelector("#c") as HTMLElement;
    expect(labelOf({ el: radio, group: "dialog" } as unknown as ScanEntry)).toBe("Theme: Dark");
    expect(labelOf({ el: box, group: "dialog" } as unknown as ScanEntry)).toBe("Read aloud");
  });
});

describe("labelOf", () => {
  it("names the profile menu's toggle 'Menu', not the person", () => {
    expect(labelOf(toggle({ "aria-label": "Raj, 2 suggested notes" }))).toBe("Menu");
    expect(labelOf(toggle({}))).toBe("Menu");
  });

  it("keeps the More button's own name, with or without a note, which the heuristic must not rename", () => {
    // The pattern was written with a literal backspace where \b belonged, so "More" never matched it.
    expect(labelOf(toggle({ "aria-label": "More" }))).toBe("More");
    expect(labelOf(toggle({ "aria-label": "More, sharing on their phone" }))).toBe("More, sharing on their phone");
  });

  it("does not treat a name that merely starts with the letters as More", () => {
    expect(labelOf(toggle({ "aria-label": "Moreno, 1 suggested note" }))).toBe("Menu");
  });

  it("prefers data-scan-label", () => {
    expect(labelOf(toggle({ "data-scan-label": "Menu", "aria-label": "Raj" }))).toBe("Menu");
  });

  it("has no control characters in its source", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/harness/input/regions.ts", "utf8")).not.toMatch(/[\x00-\x08\x0b\x0c\x0e-\x1f]/);
  });
});

describe("isInactive", () => {
  const mount = (html: string) => {
    document.body.innerHTML = html;
    return document.querySelector("button") as HTMLButtonElement;
  };

  it("keeps a plain button a target", () => {
    expect(isInactive(mount("<button>Go</button>"))).toBe(false);
  });

  it("skips what a stylesheet takes off the screen: display none on it or on an ancestor, or visibility hidden", () => {
    document.head.insertAdjacentHTML("beforeend", "<style id='t'>.gone{display:none}.ghost{visibility:hidden}</style>");
    try {
      expect(isInactive(mount("<button class='gone'>Go</button>"))).toBe(true);
      expect(isInactive(mount("<div class='gone'><section><button>Go</button></section></div>"))).toBe(true);
      expect(isInactive(mount("<button class='ghost'>Go</button>"))).toBe(true);
      expect(isInactive(mount("<div class='ghost'><button>Go</button></div>"))).toBe(true);
    } finally {
      document.getElementById("t")?.remove();
    }
  });

  it("is checked each time: a button that was hidden is a target again when it shows", () => {
    const b = mount("<button style='display:none'>Go</button>");
    expect(isInactive(b)).toBe(true);
    b.style.display = "";
    expect(isInactive(b)).toBe(false);
  });

  it("still skips hidden, inert, aria-hidden and disabled", () => {
    expect(isInactive(mount("<button hidden>Go</button>"))).toBe(true);
    expect(isInactive(mount("<div inert><button>Go</button></div>"))).toBe(true);
    expect(isInactive(mount("<div aria-hidden='true'><button>Go</button></div>"))).toBe(true);
    expect(isInactive(mount("<button disabled>Go</button>"))).toBe(true);
  });
});
