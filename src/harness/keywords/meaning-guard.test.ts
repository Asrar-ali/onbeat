import { describe, expect, it } from "vitest";
import { meaningGuard } from "./meaning-guard";

const kw = ["pain", "left arm", "night"];

describe("meaningGuard", () => {
  it("passes a sentence that keeps to the person's words", () => {
    expect(meaningGuard("My left arm hurts at night.", kw, [])).toEqual({ ok: true });
    expect(meaningGuard("I have pain in my left arm at night.", kw, [])).toEqual({ ok: true });
  });

  it("refuses a negation the person did not give", () => {
    expect(meaningGuard("My left arm doesn't hurt at night.", kw, [])).toEqual({ ok: false, reason: "negation" });
    expect(meaningGuard("My left arm does not hurt at night.", kw, [])).toEqual({ ok: false, reason: "negation" });
    expect(meaningGuard("I never have pain at night.", kw, [])).toEqual({ ok: false, reason: "negation" });
    expect(meaningGuard("I have no pain.", kw, [])).toEqual({ ok: false, reason: "negation" });
    expect(meaningGuard("Nothing hurts at night.", kw, [])).toEqual({ ok: false, reason: "negation" });
    expect(meaningGuard("I cant sleep at night.", kw, [])).toEqual({ ok: false, reason: "negation" });
  });

  it("counts words that deny without saying no as negation", () => {
    expect(meaningGuard("I am unable to sleep.", ["sleep"], [])).toEqual({ ok: false, reason: "negation" });
    for (const sentence of ["I can hardly sleep.", "I barely sleep.", "I rarely sleep.", "I seldom sleep.", "I refuse to sleep.", "She refused my sleep.", "Nope, sleep.", "Nah, sleep.", "I stopped sleep.", "Tea without sleep."]) {
      expect(meaningGuard(sentence, ["sleep"], []), sentence).toEqual({ ok: false, reason: "negation" });
    }
    // The person can still say it themselves.
    expect(meaningGuard("I am unable to sleep.", ["unable", "sleep"], [])).toEqual({ ok: true });
    expect(meaningGuard("I stopped the tea.", ["stopped", "tea"], [])).toEqual({ ok: true });
  });

  it("allows a negation when a keyword is a negation", () => {
    expect(meaningGuard("I don't want tea.", ["no", "tea"], [])).toEqual({ ok: true });
    expect(meaningGuard("I do not want tea.", ["not", "tea"], [])).toEqual({ ok: true });
    expect(meaningGuard("I don't like tea.", ["don't", "tea"], [])).toEqual({ ok: true });
    expect(meaningGuard("I can't lift my arm.", ["can't", "lift", "arm"], [])).toEqual({ ok: true });
  });

  it("does not mistake words that only contain no or not", () => {
    expect(meaningGuard("I know my arm hurts, and I notice it at night.", ["arm", "hurts", "night"], [])).toEqual({ ok: true });
  });

  it("refuses numbers and doses the person did not give", () => {
    expect(meaningGuard("I take 10 mg for my left arm.", kw, [])).toEqual({ ok: false, reason: "number" });
    expect(meaningGuard("My left arm hurts at 3 at night.", kw, [])).toEqual({ ok: false, reason: "number" });
    expect(meaningGuard("My left arm hurts twice at night.", kw, [])).toEqual({ ok: true });
    expect(meaningGuard("My left arm hurts five times at night.", kw, [])).toEqual({ ok: false, reason: "number" });
  });

  it("allows a number the person gave, in a keyword or a note", () => {
    expect(meaningGuard("I need 2 pillows.", ["2", "pillows"], [])).toEqual({ ok: true });
    expect(meaningGuard("Call at 9:30.", ["call", "9:30"], [])).toEqual({ ok: true });
    expect(meaningGuard("My appointment is at 3.", ["appointment"], ["Appointment at 3."])).toEqual({ ok: true });
  });

  it("refuses a name the person did not give", () => {
    expect(meaningGuard("Dr. Smith said my arm hurts.", kw, [])).toEqual({ ok: false, reason: "name" });
    expect(meaningGuard("Tell Sam my left arm hurts.", kw, [])).toEqual({ ok: false, reason: "name" });
  });

  it("allows a name from a keyword or a note", () => {
    expect(meaningGuard("Sam, my left arm hurts.", ["Sam", "left arm", "hurts"], [])).toEqual({ ok: true });
    expect(meaningGuard("Tell Sam my arm hurts.", ["arm", "hurts"], ["My son is Sam."])).toEqual({ ok: true });
  });

  it("refuses a health term the person did not give", () => {
    expect(meaningGuard("My knee hurts.", kw, [])).toEqual({ ok: false, reason: "health" });
    expect(meaningGuard("I took ibuprofen for my left arm.", kw, [])).toEqual({ ok: false, reason: "health" });
    expect(meaningGuard("I am allergic to peanuts.", ["allergic"], [])).toEqual({ ok: false, reason: "health" });
  });

  it("allows a health term from a keyword or a note, in either number", () => {
    expect(meaningGuard("My knee hurts.", ["knee", "hurts"], [])).toEqual({ ok: true });
    expect(meaningGuard("Both knees hurt.", ["knee", "hurts"], [])).toEqual({ ok: true });
    expect(meaningGuard("My knee hurts.", ["hurts"], ["I had knee surgery."])).toEqual({ ok: true });
  });

  it("refuses a date or day the person did not give", () => {
    expect(meaningGuard("My left arm hurts since Tuesday.", kw, [])).toEqual({ ok: false, reason: "date" });
    expect(meaningGuard("My left arm hurt yesterday.", kw, [])).toEqual({ ok: false, reason: "date" });
    expect(meaningGuard("My left arm will hurt tomorrow.", kw, [])).toEqual({ ok: false, reason: "date" });
    expect(meaningGuard("I see you in March.", ["see", "you"], [])).toEqual({ ok: false, reason: "date" });
    expect(meaningGuard("My left arm hurts this week.", kw, [])).toEqual({ ok: false, reason: "date" });
  });

  it("allows a date the person gave", () => {
    expect(meaningGuard("I can come on Friday.", ["come", "Friday"], [])).toEqual({ ok: true });
    expect(meaningGuard("My arm hurts tomorrow.", ["arm", "tomorrow"], [])).toEqual({ ok: true });
  });
});
