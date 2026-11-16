import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach } from "vitest";
import { ALL_SETTINGS_SECTIONS, rememberSettingsSections } from "@/components/settings-sections";
import { resetSessionClient } from "@/lib/session-client";

// @testing-library/react's own auto-cleanup only registers when a global
// `afterEach` exists (e.g. with `test.globals: true`). This project imports
// `afterEach` per-file instead, so register cleanup explicitly here.
afterEach(() => {
  cleanup();
});

// The session helper remembers a recent re-mint; every test starts as a fresh page.
beforeEach(() => {
  resetSessionClient();
  // Settings opens with its parts folded; tests look for controls in all of them (the folding has its own tests).
  rememberSettingsSections(ALL_SETTINGS_SECTIONS);
});

// jsdom has no showModal/close. Enough of them for components built on <dialog>:
// open the dialog, move focus into it like a browser does, and fire "close" when it closes.
if (typeof HTMLDialogElement !== "undefined" && !HTMLDialogElement.prototype.showModal) {
  const focusFirst = (dialog: HTMLDialogElement) =>
    dialog.querySelector<HTMLElement>("[autofocus], button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])")?.focus();
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
    focusFirst(this);
  };
  HTMLDialogElement.prototype.show = HTMLDialogElement.prototype.showModal;
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement, value?: string) {
    if (!this.open) return;
    this.open = false;
    if (value !== undefined) this.returnValue = value;
    this.dispatchEvent(new Event("close"));
  };
}

// Real switch users get a pause after each select (a bouncing switch is one press: see settings.ts). Tests press keys
// back to back, so storage reports "no pause" unless a test sets one itself (setSelectDebounceMs, then no forgetSettings).
if (typeof Storage !== "undefined") {
  const realGetItem = Storage.prototype.getItem;
  Storage.prototype.getItem = function (this: Storage, key: string) {
    const value = realGetItem.call(this, key);
    return value === null && key === "onbeat:select-debounce-ms" && !(globalThis as { realSelectPause?: boolean }).realSelectPause ? "0" : value;
  };
}
