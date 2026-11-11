import { describe, expect, it } from "vitest";
import { applyPrediction, emptyModel, learn, predict, wordsOf } from "./model";

const SEED = ["the", "that", "think", "thanks", "water", "want", "i", "you", "please"];
const STARTERS: Record<string, string[]> = { "": ["I", "Can"], i: ["want", "need"] };

describe("completion", () => {
  it("completes the partial word from the built-in list, most common first", () => {
    expect(predict(emptyModel(), SEED, STARTERS, "th").map((p) => p.word)).toEqual(["the", "that", "think"]);
  });
  it("puts what the person says before the built-in list", () => {
    let m = emptyModel();
    m = learn(m, "thermos please");
    m = learn(m, "thermos");
    expect(predict(m, SEED, STARTERS, "th")[0].word).toBe("thermos");
  });
  it("shows at most three and not the word already typed", () => {
    const words = predict(emptyModel(), SEED, STARTERS, "the").map((p) => p.word);
    expect(words).not.toContain("the");
    expect(predict(emptyModel(), SEED, STARTERS, "t").length).toBeLessThanOrEqual(3);
  });
  it("gives nothing for a letter that starts nothing", () => {
    expect(predict(emptyModel(), SEED, STARTERS, "zzq")).toEqual([]);
  });
});

describe("next word", () => {
  it("offers what followed the last word before", () => {
    let m = emptyModel();
    m = learn(m, "I want water");
    m = learn(m, "I want water");
    m = learn(m, "I want tea");
    expect(predict(m, SEED, STARTERS, "I want ").map((p) => p.word)[0]).toBe("water");
  });
  it("uses built-in pairs before anything is learned", () => {
    expect(predict(emptyModel(), SEED, STARTERS, "I ").map((p) => p.word)).toEqual(["want", "need"]);
  });
  it("suggests nothing for an empty box, and capitalised starts after a full stop", () => {
    expect(predict(emptyModel(), SEED, STARTERS, "")).toEqual([]);
    expect(predict(emptyModel(), SEED, STARTERS, "Hello. ").map((p) => p.word)).toEqual(["I", "Can"]);
  });
  it("nothing right after a full stop with no space", () => {
    expect(predict(emptyModel(), SEED, STARTERS, "Hello.")).toEqual([]);
  });
  it("completion looks at the word before the partial", () => {
    let m = emptyModel();
    m = learn(m, "go warm");
    m = learn(m, "I want water");
    expect(predict(m, SEED, STARTERS, "I want wa")[0].word).toBe("water");
  });
});

describe("learning", () => {
  it("keeps words only, lower-cased", () => {
    expect(wordsOf("Call 555-1234, Mum!")).toEqual(["call", "mum"]);
  });
  it("is a pure update", () => {
    const m = emptyModel();
    learn(m, "hello there");
    expect(m).toEqual(emptyModel());
  });
  it("stays small", () => {
    const letters = (n: number) => {
      let w = "";
      for (let k = n; k >= 0; k = Math.floor(k / 26) - 1) w = String.fromCharCode(97 + (k % 26)) + w;
      return w;
    };
    const text = Array.from({ length: 7000 }, (_, i) => letters(i)).join(" ");
    const m = learn(learn(emptyModel(), text), text);
    expect(Object.keys(m.uni).length).toBeLessThanOrEqual(5000);
    expect(Object.keys(m.bi).length).toBeLessThanOrEqual(5000);
  });
});

describe("applyPrediction never alters typed text", () => {
  it("keeps the typed letters and adds the rest and a space", () => {
    expect(applyPrediction("I wa", "water").text).toBe("I water ");
    expect(applyPrediction("I Wa", "water").text).toBe("I Water ");
  });
  it("adds a next word after a space", () => {
    expect(applyPrediction("I want ", "water").text).toBe("I want water ");
    expect(applyPrediction("", "I").text).toBe("I ");
  });
  it("always starts with the text as typed", () => {
    for (const t of ["", "a", "Hi th", "Hi there ", "two\nlines wa", "ok. "]) expect(applyPrediction(t, "thanks").text.startsWith(t)).toBe(true);
  });
});

describe("at the caret", () => {
  it("predicts from the text before the caret only", () => {
    expect(predict(emptyModel(), SEED, STARTERS, "I wa and then", 4).map((p) => p.word)).toEqual(["want", "water"]);
    expect(predict(emptyModel(), SEED, STARTERS, "I  and then", 2).map((p) => p.word)).toEqual(["want", "need"]);
  });
  it("offers nothing with the caret inside a word", () => {
    expect(predict(emptyModel(), SEED, STARTERS, "I want", 4)).toEqual([]);
    expect(predict(emptyModel(), SEED, STARTERS, "I want", 3)).toEqual([]);
  });
  it("inserts in the middle, keeps the tail, and puts the caret after the word and its space", () => {
    expect(applyPrediction("I wa then", "water", 4)).toEqual({ text: "I water then", caret: 8 });
    expect(applyPrediction("I wa then", "water", 4).text.endsWith(" then")).toBe(true);
    expect(applyPrediction("I wa, ok", "water", 4)).toEqual({ text: "I water, ok", caret: 7 });
  });
  it("puts the caret at the end when it was at the end", () => {
    expect(applyPrediction("I wa", "water", 4)).toEqual({ text: "I water ", caret: 8 });
  });
  it("is quiet after a digit or a hyphen", () => {
    expect(predict(emptyModel(), SEED, STARTERS, "room 12")).toEqual([]);
    expect(predict(emptyModel(), SEED, STARTERS, "well-")).toEqual([]);
    expect(predict(emptyModel(), SEED, STARTERS, "I wa1")).toEqual([]);
  });
});
