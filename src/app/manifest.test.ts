// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import manifest from "./manifest";

const root = fileURLToPath(new URL("../..", import.meta.url));
const read = (path: string) => readFileSync(root + path, "utf8");

describe("web manifest", () => {
  const m = manifest();

  it("installs as a standalone app called OnBeat that opens the conversation", () => {
    expect(m.name).toBe("OnBeat");
    expect(m.short_name).toBe("OnBeat");
    expect(m.display).toBe("standalone");
    expect(m.start_url).toBe("/");
    expect(m.scope).toBe("/");
  });

  it("starts dark: a bright splash is the harder one on a dark-mode user", () => {
    const css = read("src/app/globals.css");
    const ground = /\[data-theme="dark"\]\s*\{[^}]*--ground:\s*(#[0-9a-f]{6})/i.exec(css)![1].toLowerCase();
    expect(m.theme_color?.toLowerCase()).toBe(ground);
    expect(m.background_color?.toLowerCase()).toBe(ground);
  });

  it("has an SVG icon at any size and a maskable one", () => {
    const icons = m.icons ?? [];
    const plain = icons.find((i) => i.purpose === undefined || i.purpose === "any");
    const maskable = icons.find((i) => i.purpose === "maskable");
    expect(plain).toMatchObject({ src: "/icon.svg", sizes: "any", type: "image/svg+xml" });
    expect(maskable).toMatchObject({ sizes: "any", type: "image/svg+xml", purpose: "maskable" });
    for (const icon of [plain!, maskable!]) {
      expect(existsSync(root + "public" + icon.src), icon.src).toBe(true);
      expect(read("public" + icon.src)).toMatch(/^<svg [^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    }
  });

  it("has PNG icons for Android (192 and 512, plus a maskable 512) that really are those sizes", () => {
    const icons = m.icons ?? [];
    const png = (size: string, purpose?: string) => icons.find((i) => i.type === "image/png" && i.sizes === size && i.purpose === purpose);
    for (const icon of [png("192x192"), png("512x512"), png("512x512", "maskable")]) {
      expect(icon).toBeDefined();
      const bytes = readFileSync(root + "public" + icon!.src);
      expect(bytes.subarray(1, 4).toString()).toBe("PNG");
      const side = Number(icon!.sizes!.split("x")[0]);
      expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([side, side]);
    }
  });

  it("has a 180 x 180 PNG apple-touch-icon that the layout links", () => {
    const bytes = readFileSync(root + "public/apple-touch-icon.png");
    expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([180, 180]);
    expect(read("src/app/layout.tsx")).toMatch(/apple:\s*\{\s*url:\s*"\/apple-touch-icon\.png"/);
  });

  it("keeps the maskable icon's artwork inside the central safe zone, on a full-bleed background", () => {
    const svg = read("public/icon-maskable.svg");
    // No rounded corners to be cut again: the platform masks it.
    expect(svg).not.toMatch(/\brx=/);
    // The artwork is circles around the middle; the safe zone is a circle of 40% of the width.
    const radii = [...svg.matchAll(/<circle[^>]*\br="(\d+)"/g)].map((r) => Number(r[1]));
    expect(radii.length).toBeGreaterThan(0);
    expect(Math.max(...radii)).toBeLessThanOrEqual(512 * 0.4);
  });
});
