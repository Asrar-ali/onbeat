import { describe, expect, it } from "vitest";
import { BACK_ID, buildLayout, clampPos, describePos, distanceToBox, nearTargets, startPos, stepScan, type ScanItem, type ScanLayout } from "./scan";

const items: ScanItem[] = [
  { id: "top1", group: "top", order: 0 },
  { id: "r2", group: "replies", order: 1 },
  { id: "r1", group: "replies", order: 0 },
  { id: "card", group: "cards", order: 0 },
  { id: "f1", group: "floor", order: 0 },
];

describe("buildLayout", () => {
  it("scans replies, then floor, composer, top, and leaves out empty groups; a waiting card goes first", () => {
    expect(buildLayout(items).map((g) => g.group)).toEqual(["cards", "replies", "floor", "top"]);
    expect(buildLayout(items.filter((i) => i.group !== "cards")).map((g) => g.group)).toEqual(["replies", "floor", "top"]);
  });

  it("orders choices inside a group by order, then by page order", () => {
    expect(buildLayout(items)[1].ids).toEqual(["r1", "r2", BACK_ID]);
    const tie = buildLayout([
      { id: "b", group: "floor", order: 0 },
      { id: "a", group: "floor", order: 0 },
    ]);
    expect(tie[0].ids).toEqual(["b", "a", BACK_ID]);
  });

  it("scans only the question when it is open, and only a panel when one is open", () => {
    expect(buildLayout([...items, { id: "q", group: "confirm", order: 0 }]).map((g) => g.group)).toEqual(["confirm"]);
    expect(buildLayout([...items, { id: "d", group: "dialog", order: 0 }]).map((g) => g.group)).toEqual(["dialog"]);
  });
});

describe("the emergency button", () => {
  const base: ScanItem[] = [
    { id: "r1", group: "replies", order: 0 },
    { id: "f1", group: "floor", order: 0 },
    { id: "top1", group: "top", order: 0 },
    { id: "emergency", group: "emergency", order: 0 },
  ];

  it("is its own group, scanned last: replies, floor lines, type row, menu, then Emergency", () => {
    const layout = buildLayout([...base, { id: "type", group: "composer", order: 0 }]);
    expect(layout.map((g) => g.group)).toEqual(["replies", "floor", "composer", "top", "emergency"]);
    expect(layout.at(-1)?.ids).toEqual(["emergency"]);
    // A group of one is chosen with a single press (auto scan asks for a second: see use-scanning).
    let pos = startPos(layout);
    for (let i = 0; i < 4; i++) pos = stepScan(pos, "next", layout).pos;
    expect(stepScan(pos, "select", layout).activate).toBe("emergency");
  });

  it("Stop still goes first while something speaks, ahead of the replies", () => {
    const layout = buildLayout([...base, { id: "stop", group: "top", order: 0, priority: "stop" }]);
    expect(layout[0]).toEqual({ group: "stop", ids: ["stop"] });
    expect(layout.at(-1)?.group).toBe("emergency");
  });

  it("a panel is the only thing scanned and the highlight starts on its first control", () => {
    const layout = buildLayout([...base, { id: "a", group: "dialog", order: 0 }, { id: "b", group: "dialog", order: 0 }]);
    expect(layout).toEqual([{ group: "dialog", ids: ["a", "b"] }]);
    expect(startPos(layout)).toEqual({ level: "item", g: 0, i: 0 });
    const step = stepScan(startPos(layout), "select", layout);
    expect(step.activate).toBe("a");
    expect(step.pos).toEqual({ level: "item", g: 0, i: 0 });
    // Nothing to back out of: Escape is left to close the panel.
    expect(stepScan(startPos(layout), "back", layout).consumed).toBe(false);
  });

  it("does not count as a stop control, so the Stop key never presses it", () => {
    expect(buildLayout(base).map((g) => g.group)).not.toContain("stop");
    expect(base.some((i) => i.priority === "stop")).toBe(false);
  });
});

describe("Stop and waiting cards", () => {
  const base: ScanItem[] = [
    { id: "r1", group: "replies", order: 0 },
    { id: "f1", group: "floor", order: 0 },
    { id: "top1", group: "top", order: 0 },
  ];

  it("puts the stop controls first while something is running, Stop first in it", () => {
    const layout = buildLayout([...base, { id: "stop", group: "top", order: 5, priority: "stop" }, { id: "card", group: "cards", order: 0 }]);
    expect(layout.map((g) => g.group)).toEqual(["stop", "replies", "floor", "top"]);
    expect(layout[0].ids).toEqual(["stop", "card", BACK_ID]);
    // It is in the first group only.
    expect(layout[3].ids).toEqual(["top1"]);
  });

  it("puts a waiting card first when there is nothing to stop", () => {
    const layout = buildLayout([...base, { id: "card", group: "cards", order: 0 }]);
    expect(layout.map((g) => g.group)).toEqual(["cards", "replies", "floor", "top"]);
  });

  it("leaves the order alone with nothing to stop and no card", () => {
    expect(buildLayout(base).map((g) => g.group)).toEqual(["replies", "floor", "top"]);
  });

  it("is one press from stopping: a lone Stop is pressed by the first select", () => {
    const layout = buildLayout([...base, { id: "stop", group: "top", order: 0, priority: "stop" }]);
    expect(stepScan(startPos(layout), "select", layout).activate).toBe("stop");
  });

  it("a panel or a question still comes before everything", () => {
    const layout = buildLayout([...base, { id: "stop", group: "top", order: 0, priority: "stop" }, { id: "q", group: "confirm", order: 0 }]);
    expect(layout.map((g) => g.group)).toEqual(["confirm"]);
  });
});

describe("parts of a group", () => {
  it("a named part is a group of its own, after the group's other choices, and is named for the part", () => {
    const layout = buildLayout([
      { id: "type", group: "composer", order: 1 },
      { id: "f1", group: "composer", order: 3, part: "Feelings" },
      { id: "f2", group: "composer", order: 3, part: "Feelings" },
      { id: "n1", group: "composer", order: 3, part: "Needs" },
      { id: "n2", group: "composer", order: 3, part: "Needs" },
      { id: "add", group: "composer", order: 3 },
    ]);
    expect(layout.map((g) => [g.part ?? g.group, g.ids.filter((i) => i !== BACK_ID)])).toEqual([
      ["composer", ["type", "add"]],
      ["Feelings", ["f1", "f2"]],
      ["Needs", ["n1", "n2"]],
    ]);
    expect(describePos({ level: "group", g: 1 }, layout, (id) => id)).toBe("Feelings");
  });

  it("a part with one choice is pressed by its first select", () => {
    const layout = buildLayout([{ id: "a", group: "top", order: 1 }, { id: "newest", group: "top", order: 2, part: "Newest" }]);
    expect(stepScan({ level: "group", g: 1 }, "select", layout).activate).toBe("newest");
  });
});

describe("stepScan", () => {
  const layout: ScanLayout = [
    { group: "replies", ids: ["r1", "r2", "r3"] },
    { group: "cards", ids: ["stop"] },
  ];

  it("starts on the first group, and nothing when there is nothing", () => {
    expect(startPos(layout)).toEqual({ level: "group", g: 0 });
    expect(startPos([])).toBeNull();
    expect(stepScan(null, "next", [])).toEqual({ pos: null, consumed: false });
  });

  it("moves between groups and wraps", () => {
    const a = stepScan(startPos(layout), "next", layout);
    expect(a.pos).toEqual({ level: "group", g: 1 });
    expect(stepScan(a.pos, "next", layout).pos).toEqual({ level: "group", g: 0 });
  });

  it("selecting a group steps into it; next moves between its choices and wraps", () => {
    const inside = stepScan(startPos(layout), "select", layout);
    expect(inside.pos).toEqual({ level: "item", g: 0, i: 0 });
    expect(inside.activate).toBeUndefined();
    const second = stepScan(inside.pos, "next", layout).pos;
    expect(second).toEqual({ level: "item", g: 0, i: 1 });
    expect(stepScan({ level: "item", g: 0, i: 2 }, "next", layout).pos).toEqual({ level: "item", g: 0, i: 0 });
  });

  it("selecting a choice presses it and starts again from the first group", () => {
    const step = stepScan({ level: "item", g: 0, i: 1 }, "select", layout);
    expect(step.activate).toBe("r2");
    expect(step.pos).toEqual({ level: "group", g: 0 });
  });

  it("a group with one choice presses it straight away", () => {
    expect(stepScan({ level: "group", g: 1 }, "select", layout).activate).toBe("stop");
  });

  it("back leaves a group, and has nothing to do at the top", () => {
    expect(stepScan({ level: "item", g: 0, i: 2 }, "back", layout)).toEqual({ pos: { level: "group", g: 0 }, consumed: true });
    expect(stepScan({ level: "group", g: 1 }, "back", layout).consumed).toBe(false);
  });

  it("keeps the position valid when choices go away", () => {
    expect(clampPos({ level: "item", g: 1, i: 0 }, layout.slice(0, 1))).toEqual({ level: "group", g: 0 });
    expect(clampPos({ level: "item", g: 0, i: 2 }, [{ group: "replies", ids: ["r1"] }])).toEqual({ level: "item", g: 0, i: 0 });
  });

  it("says where the highlight is", () => {
    expect(describePos({ level: "group", g: 0 }, layout, (id) => id)).toBe("Replies");
    expect(describePos({ level: "item", g: 0, i: 1 }, layout, (id) => `label ${id}`)).toBe("label r2");
  });
});

describe("nearTargets", () => {
  const a = { left: 0, top: 0, right: 100, bottom: 50 };
  const b = { left: 0, top: 54, right: 100, bottom: 100 };
  const far = { left: 0, top: 200, right: 100, bottom: 250 };

  it("measures from a point to a box", () => {
    expect(distanceToBox(50, 25, a)).toBe(0);
    expect(distanceToBox(50, 54, a)).toBe(4);
    expect(distanceToBox(103, 54, a)).toBe(5);
  });

  it("finds a second target within 8 px of the tap, not the one tapped or one further away", () => {
    const targets = [{ id: "a", box: a }, { id: "b", box: b }, { id: "far", box: far }];
    expect(nearTargets(50, 49, "a", targets)).toEqual(["b"]);
    expect(nearTargets(50, 10, "a", targets)).toEqual([]);
    expect(nearTargets(50, 42, "a", targets)).toEqual([]);
  });
});

describe("Back", () => {
  const two: ScanItem[] = [
    { id: "f1", group: "floor", order: 0 },
    { id: "f2", group: "floor", order: 1 },
    { id: "c1", group: "composer", order: 0 },
  ];

  it("ends every group with more than one choice, and only those", () => {
    const layout = buildLayout(two);
    expect(layout[0].ids).toEqual(["f1", "f2", BACK_ID]);
    expect(layout[1].ids).toEqual(["c1"]);
  });

  it("is not in a panel, a question or an open menu", () => {
    for (const group of ["dialog", "confirm", "menu"] as const) {
      const layout = buildLayout([{ id: "a", group, order: 0 }, { id: "b", group, order: 1 }]);
      expect(layout[0].ids).toEqual(["a", "b"]);
    }
  });

  it("selecting it goes back to the group and presses nothing", () => {
    const layout = buildLayout(two);
    const step = stepScan({ level: "item", g: 0, i: 2 }, "select", layout);
    expect(step.activate).toBeUndefined();
    expect(step.pos).toEqual({ level: "group", g: 0 });
    expect(step.consumed).toBe(true);
  });

  it("is reached by stepping through the choices and wraps to the first", () => {
    const layout = buildLayout(two);
    expect(stepScan({ level: "item", g: 0, i: 1 }, "next", layout).pos).toEqual({ level: "item", g: 0, i: 2 });
    expect(stepScan({ level: "item", g: 0, i: 2 }, "next", layout).pos).toEqual({ level: "item", g: 0, i: 0 });
  });

  it("does not show in the top bar's name", () => {
    const layout = buildLayout([{ id: "a", group: "top", order: 0 }, { id: "b", group: "top", order: 1 }]);
    expect(describePos({ level: "group", g: 0 }, layout, (id) => id)).toBe("Top bar: a, b");
  });
});
