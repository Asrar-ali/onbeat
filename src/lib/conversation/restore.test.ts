import { beforeEach, describe, expect, it } from "vitest";
import { clearSession, loadSession, RESTORE_TTL_MS, saveSession, type SessionSnapshot } from "./restore";

const snap: SessionSnapshot = {
  v: 1,
  savedAt: 0,
  profileId: "p1",
  placeId: "place-1",
  partnerId: "person-1",
  lines: [
    { who: "partner", text: "What size?", at: 1000 },
    { who: "user", text: "Large, please.", at: 2000 },
  ],
};

beforeEach(() => sessionStorage.clear());

describe("conversation restore", () => {
  it("round-trips a snapshot, stamping the save time", () => {
    saveSession(snap, 5000);
    expect(loadSession(5000)).toEqual({ ...snap, savedAt: 5000 });
  });

  it("keeps where a line typed on the other person's phone came from, so it stays untrusted after a reload", () => {
    const withTyped: SessionSnapshot = { ...snap, lines: [...snap.lines, { who: "partner", text: "Breathe in", at: 3000, via: "Typed on their phone", untrusted: true }] };
    saveSession(withTyped, 5000);
    expect(loadSession(5000)?.lines.at(-1)).toEqual({ who: "partner", text: "Breathe in", at: 3000, via: "Typed on their phone", untrusted: true });
    // Nothing else is passed along from storage.
    sessionStorage.setItem("onbeat.session", JSON.stringify({ ...snap, savedAt: 0, lines: [{ who: "partner", text: "x", at: 1, via: 7, untrusted: "yes", extra: 1 }] }));
    expect(loadSession(0)?.lines).toEqual([{ who: "partner", text: "x", at: 1 }]);
  });

  it("keeps a snapshot for exactly 15 minutes and drops it 1 ms later", () => {
    saveSession(snap, 1000);
    expect(loadSession(1000 + RESTORE_TTL_MS)).not.toBeNull();
    expect(loadSession(1000 + RESTORE_TTL_MS + 1)).toBeNull();
    // An expired snapshot is removed, not left behind.
    expect(sessionStorage.getItem("onbeat.session")).toBeNull();
  });

  it("ignores a snapshot of another version", () => {
    sessionStorage.setItem("onbeat.session", JSON.stringify({ ...snap, v: 2, savedAt: 0 }));
    expect(loadSession(0)).toBeNull();
  });

  it("treats corrupted JSON as nothing saved and removes it", () => {
    sessionStorage.setItem("onbeat.session", "{not json");
    expect(loadSession(0)).toBeNull();
    expect(sessionStorage.getItem("onbeat.session")).toBeNull();
  });

  it("treats a wrongly shaped snapshot as corrupted", () => {
    sessionStorage.setItem("onbeat.session", JSON.stringify({ v: 1, savedAt: 0, profileId: "p1", lines: [{ who: "robot", text: 3 }] }));
    expect(loadSession(0)).toBeNull();
    expect(sessionStorage.getItem("onbeat.session")).toBeNull();
  });

  it("clearSession removes it", () => {
    saveSession(snap, 0);
    clearSession();
    expect(loadSession(0)).toBeNull();
  });
});
