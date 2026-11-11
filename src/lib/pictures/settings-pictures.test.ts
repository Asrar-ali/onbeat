import { beforeEach, describe, expect, it } from "vitest";
import { applyPicturesDefault, forgetSettings, getSettings, setPictures } from "@/lib/settings";

beforeEach(() => {
  localStorage.clear();
  forgetSettings();
});

describe("Show pictures setting", () => {
  it("is off by default", () => expect(getSettings().pictures).toBe(false));
  it("is kept", () => {
    setPictures(true);
    forgetSettings();
    expect(getSettings().pictures).toBe(true);
  });
  it("turns on when reading is hard and nothing was chosen", () => {
    applyPicturesDefault("keywords");
    expect(getSettings().pictures).toBe(true);
    forgetSettings();
    localStorage.clear();
    applyPicturesDefault("short");
    expect(getSettings().pictures).toBe(true);
  });
  it("stays off when reading is fine", () => {
    applyPicturesDefault("full");
    expect(getSettings().pictures).toBe(false);
  });
  it("never overrides a choice the person made", () => {
    setPictures(false);
    applyPicturesDefault("keywords");
    expect(getSettings().pictures).toBe(false);
  });
});
