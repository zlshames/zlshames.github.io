import { decodePortrait, PORTRAIT_ASPECT } from "./formations";
import { type Region, type Regions, StrokeField } from "./StrokeField";
import {
  buildTimeline,
  type Keyframe,
  type PageMetrics,
  STEPS,
  stageAt,
  stepScroll,
} from "./timeline";

const WIDE = 900;
const INTRO_MS = 2600;
/** Empty share of the portrait image above the hair. */
const HEADROOM = 0.14;
const REDRAW_MS = 3200;

function required<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing ${selector}`);
  return element;
}

const pageTop = (el: Element) => el.getBoundingClientRect().top + window.scrollY;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

interface Layout {
  width: number;
  viewport: number;
  canvasHeight: number;
  /** On narrow screens the drawing shares a column with this text. */
  introBottom: number;
  stepsHeight: number;
}

function layoutRegions(layout: Layout): Regions {
  const { width, viewport, canvasHeight, introBottom, stepsHeight } = layout;
  const wide = width >= WIDE;
  const stageTop = viewport * 0.05;
  const stageRoom = viewport - stepsHeight - stageTop - 56;
  const stage: Region = wide
    ? { x: width * 0.47, y: viewport * 0.11, width: width * 0.47, height: viewport * 0.78 }
    : { x: 20, y: stageTop, width: width - 40, height: Math.min(viewport * 0.44, stageRoom) };
  const portraitHeight = wide
    ? Math.min(viewport * 1.1, (width * 0.68) / PORTRAIT_ASPECT)
    : Math.min(
        (viewport - introBottom - 8) / (1 - HEADROOM),
        viewport * 0.68,
        (width * 1.3) / PORTRAIT_ASPECT,
      );
  const portraitWidth = portraitHeight * PORTRAIT_ASPECT;
  return {
    portrait: {
      x: wide ? width * 0.7 - portraitWidth * 0.48 : (width - portraitWidth) / 2,
      y: viewport - portraitHeight * 0.995,
      width: portraitWidth,
      height: portraitHeight,
    },
    noise: wide
      ? { x: width * 0.4, y: 0, width: width * 0.62, height: viewport }
      : { x: -10, y: 0, width: width + 20, height: viewport * 0.56 },
    map: stage,
    workflow: stage,
    loop: stage,
    bubbles: stage,
    pocket: {
      x: 0,
      y: canvasHeight - viewport * (wide ? 0.44 : 0.4),
      width,
      height: viewport * (wide ? 0.45 : 0.41),
    },
  };
}

/** Wires the stroke field to scroll and the list of steps. */
export async function startStrokes(): Promise<void> {
  const root = document.documentElement;
  const canvas = required<HTMLCanvasElement>("[data-strokes]");
  const approach = required<HTMLElement>("[data-approach]");
  const pinned = required<HTMLElement>("[data-approach-pin]");
  const intro = required<HTMLElement>("[data-intro]");
  const stepsText = required<HTMLElement>("[data-approach-text]");
  const bubbles = required<HTMLElement>("#bluebubbles");
  const contact = required<HTMLElement>("#contact");
  const steps = [...document.querySelectorAll<HTMLElement>("[data-step]")];
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  const response = await fetch("/portrait.bin");
  if (!response.ok) throw new Error(`Portrait failed to load: ${response.status}`);
  const portrait = decodePortrait(await response.arrayBuffer());

  const styles = getComputedStyle(root);
  const field = new StrokeField(
    canvas,
    {
      ink: styles.getPropertyValue("--ink"),
      chalk: styles.getPropertyValue("--chalk"),
      pink: styles.getPropertyValue("--pink"),
    },
    portrait,
  );

  let metrics: PageMetrics;
  let timeline: Keyframe[] = [];
  let stage = 1;
  let shownStage = -1;
  let shownScroll = -1;
  let activeStep = -1;
  let lastTime = 0;
  let clock = 0;
  let needsDraw = true;
  let playback: { start: number; duration: number; from: number } | null = null;

  const measure = () => {
    const viewport = pinned.offsetHeight;
    metrics = {
      viewport,
      approachTop: pageTop(approach),
      approachHeight: approach.offsetHeight,
      bubblesTop: pageTop(bubbles),
      contactTop: pageTop(contact),
      maxScroll: root.scrollHeight - window.innerHeight,
    };
    timeline = buildTimeline(metrics);
    const regions = layoutRegions({
      width: canvas.clientWidth,
      viewport,
      canvasHeight: canvas.clientHeight,
      introBottom: pageTop(intro) + intro.offsetHeight,
      stepsHeight: stepsText.offsetHeight,
    });
    field.resize(regions, { fadeDown: canvas.clientWidth < WIDE });
    shownScroll = -1;
    needsDraw = true;
  };

  /** Opaque sections slide over the canvas; don't paint what nobody can see. */
  const isVisible = () => {
    const y = window.scrollY;
    const afterApproach = metrics.approachTop + metrics.approachHeight;
    const bubblesEnd = metrics.bubblesTop + bubbles.offsetHeight;
    return (
      y < afterApproach ||
      (y + window.innerHeight > metrics.bubblesTop && y < bubblesEnd) ||
      y + window.innerHeight > metrics.contactTop
    );
  };

  const setActiveStep = () => {
    const progress = window.scrollY - metrics.approachTop;
    const length = (metrics.approachHeight - metrics.viewport) / STEPS;
    // Hand over the text midway through each morph.
    const step = Math.min(STEPS - 1, Math.max(0, Math.floor(progress / length + 0.25)));
    if (step === activeStep) return;
    activeStep = step;
    steps.forEach((el, i) => {
      el.toggleAttribute("data-active", i === step);
      const button = el.querySelector("button");
      if (i === step) button?.setAttribute("aria-current", "step");
      else button?.removeAttribute("aria-current");
    });
  };

  const frame = (now: number) => {
    requestAnimationFrame(frame);
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;
    setActiveStep();
    if (!isVisible()) return;

    const target = stageAt(timeline, window.scrollY);
    if (reduceMotion.matches) {
      stage = Math.round(target);
      playback = null;
    } else if (playback && target < 0.05) {
      const t = (now - playback.start) / playback.duration;
      const eased = easeInOut(Math.min(Math.max(t, 0), 1));
      // The intro plays noise -> portrait. A redraw goes out and comes back.
      stage = playback.from === 1 ? 1 - eased : Math.sin(eased * Math.PI) * 0.999;
      if (t >= 1) playback = null;
    } else {
      playback = null;
      stage += (target - stage) * (1 - Math.exp(-dt * 7));
      if (Math.abs(target - stage) < 0.0005) stage = target;
    }

    const ambient = !reduceMotion.matches && stage > 0 && stage < 5;
    // On narrow screens the text sits under the bubbles, so they scroll together.
    // The noise starts below the headline and rises as the page scrolls.
    if (canvas.clientWidth < WIDE && window.scrollY !== shownScroll) {
      shownScroll = window.scrollY;
      const toApproach = Math.max(0, 1 - shownScroll / metrics.approachTop);
      field.moveTo("noise", toApproach * metrics.viewport * 0.46);
      field.moveTo("bubbles", metrics.bubblesTop - shownScroll + metrics.viewport * 0.06);
      needsDraw = true;
    }
    if (!needsDraw && !ambient && stage === shownStage) return;

    if (!reduceMotion.matches) clock += dt;
    field.draw({ stage, time: clock });
    shownStage = stage;
    needsDraw = false;
  };

  measure();
  let resizeTimer = 0;
  new ResizeObserver(() => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(measure, 80);
  }).observe(document.body);
  window.addEventListener("resize", () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(measure, 80);
  });

  steps.forEach((el, i) => {
    el.querySelector("button")?.addEventListener("click", () => {
      window.scrollTo({
        top: stepScroll(metrics, i) + 2,
        behavior: reduceMotion.matches ? "auto" : "smooth",
      });
    });
  });

  document.querySelector("[data-redraw]")?.addEventListener("click", () => {
    if (reduceMotion.matches || playback) return;
    playback = { start: performance.now(), duration: REDRAW_MS, from: 0 };
  });

  canvas.addEventListener("webglcontextlost", () => root.classList.add("no-strokes"));

  root.classList.add("strokes-ready");
  requestAnimationFrame((now) => {
    lastTime = now;
    playback = { start: now + 150, duration: INTRO_MS, from: 1 };
    frame(now);
  });
}
