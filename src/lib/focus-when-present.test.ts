import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { focusWhenPresent } from "./focus-when-present";

beforeEach(() => {
  vi.useFakeTimers();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
});

const add = () => {
  const h = document.createElement("h2");
  h.id = "research-heading";
  h.tabIndex = -1;
  document.body.append(h);
  return h;
};

describe("focusWhenPresent", () => {
  it("focuses and scrolls to the element when it appears, however late", async () => {
    focusWhenPresent("research-heading");
    await vi.advanceTimersByTimeAsync(100);
    expect(document.activeElement).toBe(document.body);
    const h = add();
    await vi.advanceTimersByTimeAsync(50);
    expect(document.activeElement).toBe(h);
    expect(h.scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it("works at once when it is there already, and does not keep looking afterwards", async () => {
    const h = add();
    const find = vi.spyOn(document, "getElementById");
    focusWhenPresent("research-heading");
    await vi.advanceTimersByTimeAsync(500);
    expect(document.activeElement).toBe(h);
    expect(find).toHaveBeenCalledTimes(1);
  });

  it("gives up after its frames, and can be cancelled", async () => {
    const find = vi.spyOn(document, "getElementById");
    focusWhenPresent("nothing", 3);
    await vi.advanceTimersByTimeAsync(500);
    expect(find).toHaveBeenCalledTimes(3);
    find.mockClear();
    focusWhenPresent("nothing")();
    await vi.advanceTimersByTimeAsync(500);
    expect(find).not.toHaveBeenCalled();
  });
});
