/** A point on the page: at this scroll offset, show this formation. */
export interface Keyframe {
  scroll: number;
  stage: number;
}

/** Reads the stage for a scroll offset, easing linearly between keyframes. */
export function stageAt(keyframes: Keyframe[], scroll: number): number {
  const next = keyframes.findIndex((k) => k.scroll > scroll);
  if (next === -1) return keyframes.at(-1)?.stage ?? 0;
  const b = keyframes[next] as Keyframe;
  const a = keyframes[next - 1];
  if (!a) return b.stage;
  return a.stage + ((scroll - a.scroll) / (b.scroll - a.scroll)) * (b.stage - a.stage);
}

export interface PageMetrics {
  viewport: number;
  approachTop: number;
  approachHeight: number;
  bubblesTop: number;
  contactTop: number;
  maxScroll: number;
}

export const STEPS = 3;
/** Share of each step spent holding still before the next morph. */
const HOLD = 0.5;

/** Steps split the section's scrollable distance evenly. */
export function stepScroll(m: PageMetrics, step: number): number {
  return m.approachTop + (step * (m.approachHeight - m.viewport)) / STEPS;
}

export function buildTimeline(m: PageMetrics): Keyframe[] {
  const frames: Keyframe[] = [
    { scroll: 0, stage: 0 },
    { scroll: m.viewport * 0.12, stage: 0 },
    // Passes through the noise on the way to the first step.
    { scroll: m.approachTop - m.viewport * 0.05, stage: 2 },
  ];
  const step = (m.approachHeight - m.viewport) / STEPS;
  for (let i = 0; i < STEPS - 1; i++) {
    const start = stepScroll(m, i);
    frames.push(
      { scroll: start + step * HOLD, stage: i + 2 },
      { scroll: start + step, stage: i + 3 },
    );
  }
  frames.push(
    { scroll: m.bubblesTop - m.viewport * 0.95, stage: 4 },
    { scroll: m.bubblesTop - m.viewport * 0.2, stage: 5 },
    { scroll: m.contactTop - m.viewport * 0.95, stage: 5 },
    { scroll: Math.min(m.contactTop, m.maxScroll) - 1, stage: 6 },
  );
  return frames;
}
