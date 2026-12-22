import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { buildFormation, COUNT, decodePortrait, FLOATS, FORMATIONS } from "./formations";
import { buildTimeline, stageAt } from "./timeline";

describe("formations", () => {
  const built = FORMATIONS.filter((name) => name !== "portrait");

  it.each(built)("%s uses every stroke at wide and narrow shapes", (name) => {
    for (const aspect of [0.9, 1.1, 3.4]) {
      const { geometry, style } = buildFormation(name, aspect);
      expect(geometry).toHaveLength(COUNT * FLOATS);
      expect(geometry.every(Number.isFinite)).toBe(true);
      expect(style.every(Number.isFinite)).toBe(true);
    }
  });

  it("decodes the engraved portrait", async () => {
    const file = await readFile("public/portrait.bin");
    expect(file.byteLength).toBe(COUNT * 7);
    const { geometry } = decodePortrait(new Uint8Array(file).buffer);
    expect(geometry.every(Number.isFinite)).toBe(true);
  });
});

describe("timeline", () => {
  const metrics = {
    viewport: 900,
    approachTop: 900,
    approachHeight: 3000,
    bubblesTop: 10_000,
    contactTop: 13_000,
    maxScroll: 13_000,
  };
  const timeline = buildTimeline(metrics);

  it("only ever moves forward down the page", () => {
    timeline.slice(1).forEach((frame, i) => {
      expect(frame.scroll).toBeGreaterThanOrEqual(timeline[i]?.scroll ?? 0);
      expect(frame.stage).toBeGreaterThanOrEqual(timeline[i]?.stage ?? 0);
    });
  });

  it("starts on the portrait and ends on the pocket print", () => {
    expect(stageAt(timeline, 0)).toBe(0);
    expect(stageAt(timeline, metrics.maxScroll)).toBe(6);
  });
});
