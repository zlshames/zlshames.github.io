/**
 * Every arrangement the 20,000 strokes can take. A formation is laid out in a
 * box `aspect` wide and 1 tall; the renderer scales that box onto the page.
 */
export const COUNT = 20_000;
export const FLOATS = 4;

export const Tone = { ink: 0, chalk: 1, pink: 2 } as const;
type ToneValue = (typeof Tone)[keyof typeof Tone];

export const FORMATIONS = [
  "portrait",
  "noise",
  "map",
  "workflow",
  "loop",
  "bubbles",
  "pocket",
] as const;
export type FormationName = (typeof FORMATIONS)[number];

export interface Stroke {
  x: number;
  y: number;
  angle: number;
  length: number;
  width: number;
  tone: ToneValue;
  /** Position along a path, 0..1. Drives the travelling pulse; -1 for none. */
  phase?: number;
}

export interface Formation {
  /** x, y, angle, length */
  geometry: Float32Array;
  /** width, tone, phase, x / aspect */
  style: Float32Array;
}

type Random = () => number;

function createRandom(seed: number): Random {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Orders strokes top to bottom in equal bands, then left to right in each band.
 * Stroke n of one formation is therefore near stroke n of the next, so morphs
 * flow instead of tangling.
 */
function pack(strokes: Stroke[], aspect: number): Formation {
  if (strokes.length !== COUNT) {
    throw new Error(`A formation needs ${COUNT} strokes, got ${strokes.length}`);
  }
  const bandSize = 200;
  const byY = [...strokes].sort((a, b) => a.y - b.y);
  const geometry = new Float32Array(COUNT * FLOATS);
  const style = new Float32Array(COUNT * FLOATS);
  for (let start = 0; start < COUNT; start += bandSize) {
    const band = byY.slice(start, start + bandSize).sort((a, b) => a.x - b.x);
    band.forEach((s, i) => {
      const at = (start + i) * FLOATS;
      geometry.set([s.x, s.y, s.angle, s.length], at);
      style.set([s.width, s.tone, s.phase ?? -1, s.x / aspect], at);
    });
  }
  return { geometry, style };
}

/** Splits COUNT into whole-number shares proportional to `weights`. */
function shares(weights: number[], total = COUNT): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  let used = 0;
  let running = 0;
  return weights.map((w) => {
    running += w;
    const share = Math.round((running / sum) * total) - used;
    used += share;
    return share;
  });
}

/** Decodes the 7-byte records written by scripts/engrave.mjs. */
export function decodePortrait(buffer: ArrayBuffer): Formation {
  const view = new DataView(buffer);
  const imageWidth = 720;
  const imageHeight = 813;
  const strokes = Array.from({ length: COUNT }, (_, n): Stroke => {
    const at = n * 7;
    const tone = view.getUint8(at + 5);
    const isInk = tone < 128;
    const amount = isInk ? 1 - tone / 127 : (tone - 128) / 127;
    const spacing = view.getUint8(at + 6) / 24 / imageHeight;
    return {
      x: ((view.getUint16(at, true) / 65535) * imageWidth) / imageHeight,
      y: view.getUint16(at + 2, true) / 65535,
      angle: (view.getUint8(at + 4) / 256) * Math.PI,
      length: spacing * (1 + amount * 0.9),
      width: spacing * (0.2 + amount * 0.52),
      tone: isInk ? Tone.ink : Tone.chalk,
    };
  });
  return pack(strokes, PORTRAIT_ASPECT);
}
export const PORTRAIT_ASPECT = 720 / 813;

/** Every size, every direction, nothing lined up yet. */
function noise(aspect: number, random: Random): Stroke[] {
  return Array.from({ length: COUNT }, () => {
    const pick = random();
    const size = 0.3 + random() ** 3 * 1.7;
    return {
      x: random() * aspect,
      y: random(),
      angle: random() * Math.PI,
      length: 0.011 * size,
      width: 0.0021 * (0.6 + size * 0.45),
      tone: pick < 0.52 ? Tone.ink : pick < 0.97 ? Tone.chalk : Tone.pink,
    };
  });
}

function disc(
  cx: number,
  cy: number,
  radius: number,
  count: number,
  tone: ToneValue,
  phase = -1,
): Stroke[] {
  // Sunflower packing, each stroke turned to follow the rim.
  const spacing = radius * Math.sqrt(Math.PI / Math.max(count, 1));
  return Array.from({ length: count }, (_, i) => {
    const r = radius * Math.sqrt((i + 0.5) / count);
    const theta = i * Math.PI * (3 - Math.sqrt(5));
    return {
      x: cx + Math.cos(theta) * r,
      y: cy + Math.sin(theta) * r,
      angle: theta + Math.PI / 2,
      length: spacing * 1.5,
      width: spacing * 0.7,
      tone,
      phase,
    };
  });
}

interface Point {
  x: number;
  y: number;
}

/** Strokes laid end to end along a quadratic curve, in parallel strands. */
function curve(
  from: Point,
  via: Point,
  to: Point,
  count: number,
  strands: number,
  gap: number,
  tone: ToneValue,
): Stroke[] {
  const perStrand = Math.ceil(count / strands);
  return Array.from({ length: count }, (_, i) => {
    const strand = Math.floor(i / perStrand);
    const inStrand = Math.min(perStrand, count - strand * perStrand);
    const t = ((i % perStrand) + 0.5) / inStrand;
    const u = 1 - t;
    const dx = 2 * u * (via.x - from.x) + 2 * t * (to.x - via.x);
    const dy = 2 * u * (via.y - from.y) + 2 * t * (to.y - via.y);
    const speed = Math.hypot(dx, dy) || 1;
    const offset = (strand - (strands - 1) / 2) * gap;
    return {
      x: u * u * from.x + 2 * u * t * via.x + t * t * to.x - (dy / speed) * offset,
      y: u * u * from.y + 2 * u * t * via.y + t * t * to.y + (dx / speed) * offset,
      angle: Math.atan2(dy, dx),
      length: Math.min((speed / inStrand) * 0.72, 0.012),
      width: gap * 0.5,
      tone,
      phase: t,
    };
  });
}

/** One need in the middle, connected to everything around it. */
function map(aspect: number, random: Random): Stroke[] {
  const centre: Point = { x: aspect * 0.5, y: 0.5 };
  const nodes: (Point & { r: number; tone: ToneValue })[] = [
    { ...centre, r: 0.105, tone: Tone.pink },
  ];
  for (let tries = 0; nodes.length < 24 && tries < 6000; tries++) {
    const r = 0.018 + random() ** 2 * 0.045;
    const p = {
      x: r + random() * (aspect - 2 * r),
      y: r + random() * (1 - 2 * r),
    };
    if (nodes.every((n) => Math.hypot(n.x - p.x, n.y - p.y) > n.r + r + 0.075)) {
      nodes.push({ ...p, r, tone: random() < 0.5 ? Tone.ink : Tone.chalk });
    }
  }
  const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
  const links: [number, number][] = [];
  nodes.forEach((node, i) => {
    if (i === 0) return;
    // Connect each node to whichever earlier node is closest, biased inward,
    // which yields a tree rooted at the centre.
    let parent = 0;
    let best = Number.POSITIVE_INFINITY;
    nodes.forEach((other, j) => {
      if (j === i || distance(other, centre) >= distance(node, centre)) return;
      const cost = distance(node, other) + distance(other, centre) * 0.35;
      if (cost < best) {
        best = cost;
        parent = j;
      }
    });
    links.push([parent, i]);
  });

  const discBudget = 11_000;
  const discShares = shares(
    nodes.map((n) => n.r ** 1.6),
    discBudget,
  );
  const linkShares = shares(
    links.map(([a, b]) => distance(nodes[a] as Point, nodes[b] as Point)),
    COUNT - discBudget,
  );
  return [
    ...nodes.flatMap((n, i) => disc(n.x, n.y, n.r, discShares[i] ?? 0, n.tone)),
    ...links.flatMap(([a, b], i) => {
      const parent = nodes[a] as (typeof nodes)[number];
      const child = nodes[b] as (typeof nodes)[number];
      // Run from rim to rim so links never cross the discs.
      const length = distance(parent, child);
      const along = (r: number): Point => ({
        x: parent.x + ((child.x - parent.x) * r) / length,
        y: parent.y + ((child.y - parent.y) * r) / length,
      });
      const from = along(parent.r + 0.012);
      const to = along(length - child.r - 0.006);
      const bend = (random() - 0.5) * 0.3;
      const via = {
        x: (from.x + to.x) / 2 - (to.y - from.y) * bend,
        y: (from.y + to.y) / 2 + (to.x - from.x) * bend,
      };
      return curve(from, via, to, linkShares[i] ?? 0, 5, 0.0032, Tone.ink);
    }),
  ];
}

/** A square patch of slanted hatching. */
function patch(centre: Point, size: number, count: number, tone: ToneValue): Stroke[] {
  const rows = Math.round(Math.sqrt(count));
  const cell = size / rows;
  return shares(new Array<number>(rows).fill(1), count).flatMap((perRow, row) =>
    Array.from(
      { length: perRow },
      (_, i): Stroke => ({
        x: centre.x - size / 2 + ((i + 0.5) / perRow) * size,
        y: centre.y - size / 2 + (row + 0.5) * cell,
        angle: -Math.PI / 4,
        length: cell * 1.35,
        width: cell * 0.6,
        tone,
      }),
    ),
  );
}

/** Several inputs meet one integration, which hands work on to the right places. */
function workflow(aspect: number, _random: Random): Stroke[] {
  const node = (x: number, y: number, size: number, tone: ToneValue) => ({
    x: x * aspect,
    y,
    size: size * Math.min(aspect, 1),
    tone,
  });
  const nodes = [
    node(0.08, 0.16, 0.13, Tone.ink),
    node(0.08, 0.5, 0.13, Tone.chalk),
    node(0.08, 0.84, 0.13, Tone.ink),
    node(0.4, 0.5, 0.24, Tone.pink),
    node(0.68, 0.28, 0.15, Tone.chalk),
    node(0.68, 0.72, 0.15, Tone.ink),
    node(0.93, 0.12, 0.11, Tone.ink),
    node(0.93, 0.42, 0.11, Tone.chalk),
    node(0.93, 0.72, 0.11, Tone.chalk),
  ];
  const links = [
    [0, 3],
    [1, 3],
    [2, 3],
    [3, 4],
    [3, 5],
    [4, 6],
    [4, 7],
    [5, 8],
  ] as const;
  const nodeBudget = 12_000;
  const nodeShares = shares(
    nodes.map((n) => n.size ** 1.7),
    nodeBudget,
  );
  const spans = links.map(([a, b]) => {
    const from = nodes[a] as (typeof nodes)[number];
    const to = nodes[b] as (typeof nodes)[number];
    return {
      from: { x: from.x + from.size / 2 + 0.012, y: from.y },
      to: { x: to.x - to.size / 2 - 0.012, y: to.y },
    };
  });
  const linkShares = shares(
    spans.map(({ from, to }) => Math.hypot(to.x - from.x, to.y - from.y)),
    COUNT - nodeBudget,
  );
  return [
    ...nodes.flatMap((n, i) => patch(n, n.size, nodeShares[i] ?? 0, n.tone)),
    ...spans.flatMap(({ from, to }, i) => {
      // Two mirrored curves make one S, leaving and arriving level.
      const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
      const count = linkShares[i] ?? 0;
      const half = Math.floor(count / 2);
      const strands = 5;
      const gap = 0.0036;
      const out = { x: (from.x + middle.x) / 2, y: from.y };
      const back = { x: (middle.x + to.x) / 2, y: to.y };
      return [
        ...curve(from, out, middle, half, strands, gap, Tone.ink).map((s) => ({
          ...s,
          phase: (s.phase ?? 0) / 2,
        })),
        ...curve(middle, back, to, count - half, strands, gap, Tone.ink).map((s) => ({
          ...s,
          phase: 0.5 + (s.phase ?? 0) / 2,
        })),
      ];
    }),
  ];
}

/** Two arrows chasing each other: what the field learns, and what product ships. */
function loop(aspect: number, _random: Random): Stroke[] {
  const unit = Math.min(aspect, 1);
  const centre: Point = { x: aspect / 2, y: 0.5 };
  const radius = unit * 0.37;
  const band = unit * 0.105;
  const headWidth = band * 2;
  const bodySweep = Math.PI * 0.72;
  const headSweep = Math.PI * 0.17;
  const core = 2400;
  const perArrow = (COUNT - core) / 2;
  const bodyArea = bodySweep * radius * band;
  const headArea = (headSweep * radius * headWidth) / 2;
  const [bodyCount = 0, headCount = 0] = shares([bodyArea, headArea], perArrow);
  const cell = Math.sqrt(bodyArea / bodyCount);

  /** `t` runs along the arrow, `across` from its inner edge to its outer one. */
  const at = (start: number, t: number, across: number, tone: ToneValue): Stroke => {
    const theta = start + t * (bodySweep + headSweep);
    const r = radius + across;
    return {
      x: centre.x + Math.cos(theta) * r,
      y: centre.y + Math.sin(theta) * r,
      angle: theta + Math.PI / 2,
      length: cell * 1.5,
      width: cell * 0.56,
      tone,
      phase: t,
    };
  };
  const neck = bodySweep / (bodySweep + headSweep);

  const arrow = (start: number, tone: ToneValue): Stroke[] => {
    const lanes = Math.round(band / cell);
    const body = shares(new Array<number>(lanes).fill(1), bodyCount).flatMap((n, lane) =>
      Array.from({ length: n }, (_, i) =>
        at(
          start,
          ((i + (lane % 2 ? 0.75 : 0.25)) / n) * neck,
          ((lane + 0.5) / lanes - 0.5) * band,
          tone,
        ),
      ),
    );
    const slices = Math.round((headSweep * radius) / cell);
    const taper = Array.from({ length: slices }, (_, i) => 1 - (i + 0.5) / slices);
    const head = shares(taper, headCount).flatMap((n, slice) =>
      Array.from({ length: n }, (_, i) =>
        at(
          start,
          neck + ((slice + 0.5) / slices) * (1 - neck),
          ((i + 0.5) / n - 0.5) * headWidth * (taper[slice] ?? 0),
          tone,
        ),
      ),
    );
    return [...body, ...head];
  };

  return [
    ...disc(centre.x, centre.y, unit * 0.11, core, Tone.pink),
    ...arrow(-Math.PI * 0.95, Tone.ink),
    ...arrow(Math.PI * 0.05, Tone.chalk),
  ];
}

/** Signed distance to a speech bubble with a tail; negative inside. */
function bubbleDistance(
  p: Point,
  box: { x: number; y: number; w: number; h: number; tail: -1 | 1 },
): number {
  const r = Math.min(box.h * 0.36, box.w * 0.3);
  const qx = Math.abs(p.x - box.x) - box.w / 2 + r;
  const qy = Math.abs(p.y - box.y) - box.h / 2 + r;
  const body = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  // The tail is a crescent: one circle minus another.
  const tx = box.x + box.tail * (box.w / 2 - r * 0.32);
  const ty = box.y + box.h / 2 - r * 0.42;
  const outer = Math.hypot(p.x - tx, p.y - ty) - r * 0.6;
  const cut = r * 0.62 - Math.hypot(p.x - (tx + box.tail * r * 0.66), p.y - (ty - r * 0.42));
  return Math.min(body, Math.max(outer, cut));
}

/** A conversation: chalk bubble typing, ink bubble replying. */
function bubbles(aspect: number, random: Random): Stroke[] {
  const unit = Math.min(aspect, 1.05);
  const left = (aspect - unit) / 2;
  const top = (1 - unit) / 2;
  const boxes = [
    { x: 0.42, y: 0.31, w: 0.8, h: 0.46, tail: -1 as const, tone: Tone.chalk },
    { x: 0.65, y: 0.79, w: 0.62, h: 0.32, tail: 1 as const, tone: Tone.ink },
  ].map((b) => ({
    ...b,
    x: left + b.x * unit,
    y: top + b.y * unit,
    w: b.w * unit,
    h: b.h * unit,
  }));
  const counts = shares(boxes.map((b) => b.w * b.h));
  const strokes: Stroke[] = [];
  boxes.forEach((box, b) => {
    const target = counts[b] ?? 0;
    const spacing = Math.sqrt((box.w * box.h) / target);
    const isTyping = b === 0;
    const dots = isTyping
      ? [-1, 0, 1].map((d) => ({ x: box.x + d * box.w * 0.19, y: box.y, r: box.h * 0.1 }))
      : [];
    // Pick a jittered grid fine enough to overfill, then thin it to the target.
    const candidates: Stroke[] = [];
    const step = spacing * 0.93;
    for (let y = box.y - box.h * 0.6; y < box.y + box.h * 0.6; y += step) {
      for (let x = box.x - box.w * 0.6; x < box.x + box.w * 0.6; x += step) {
        const p = {
          x: x + (random() - 0.5) * step * 0.7,
          y: y + (random() - 0.5) * step * 0.7,
        };
        const d = bubbleDistance(p, box);
        if (d > -spacing * 0.4) continue;
        const e = 0.002;
        const gx =
          bubbleDistance({ x: p.x + e, y: p.y }, box) - bubbleDistance({ x: p.x - e, y: p.y }, box);
        const gy =
          bubbleDistance({ x: p.x, y: p.y + e }, box) - bubbleDistance({ x: p.x, y: p.y - e }, box);
        const dot = dots.find((c) => Math.hypot(p.x - c.x, p.y - c.y) < c.r);
        candidates.push({
          ...p,
          angle: dot ? Math.atan2(p.y - dot.y, p.x - dot.x) : Math.atan2(gy, gx) + Math.PI / 2,
          length: spacing * 1.7,
          width: spacing * 0.56,
          tone: dot ? Tone.ink : box.tone,
        });
      }
    }
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [candidates[i], candidates[j]] = [candidates[j] as Stroke, candidates[i] as Stroke];
    }
    for (let i = 0; i < target; i++) {
      strokes.push(candidates[i % candidates.length] as Stroke);
    }
  });
  return strokes;
}

/** The print on the shirt pocket: patches of parallel stripes, each its own way. */
function pocket(aspect: number, random: Random): Stroke[] {
  const patchCount = Math.round(9 + aspect * 9);
  const patches = Array.from({ length: patchCount }, () => ({
    x: random() * aspect,
    y: random(),
    angle: 0,
  }));
  // Spread patch centres so no sliver is too thin to show its stripes.
  for (let step = 0; step < 60; step++) {
    for (const a of patches) {
      for (const b of patches) {
        if (a === b) continue;
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const d = Math.hypot(dx, dy) || 0.001;
        const want = Math.sqrt(aspect / patchCount) * 1.05;
        if (d < want) {
          a.x = Math.min(aspect, Math.max(0, a.x + (dx / d) * (want - d) * 0.2));
          a.y = Math.min(1, Math.max(0, a.y + (dy / d) * (want - d) * 0.2));
        }
      }
    }
  }
  patches.forEach((p, i) => {
    p.angle = ((i * 0.382) % 1) * Math.PI;
  });

  const spacing = Math.sqrt(aspect / COUNT);
  const stripe = 0.056;
  const cols = Math.round(aspect / spacing);
  return Array.from({ length: COUNT }, (_, n) => {
    const x = (((n % cols) + 0.5 + (random() - 0.5) * 0.5) / cols) * aspect;
    const y = (Math.floor(n / cols) + 0.5 + (random() - 0.5) * 0.5) / (COUNT / cols);
    let nearest = patches[0] as (typeof patches)[number];
    let best = Number.POSITIVE_INFINITY;
    for (const p of patches) {
      const d = (p.x - x) ** 2 + (p.y - y) ** 2;
      if (d < best) {
        best = d;
        nearest = p;
      }
    }
    const across = -Math.sin(nearest.angle) * x + Math.cos(nearest.angle) * y;
    const band = across / stripe;
    const isInk = band - Math.floor(band) < 0.5;
    return {
      x,
      y,
      angle: nearest.angle,
      length: spacing * 2.1,
      width: spacing * 0.62,
      tone: isInk ? Tone.ink : Tone.chalk,
    };
  });
}

const builders: Record<
  Exclude<FormationName, "portrait">,
  (aspect: number, random: Random) => Stroke[]
> = { noise, map, workflow, loop, bubbles, pocket };

export function buildFormation(
  name: Exclude<FormationName, "portrait">,
  aspect: number,
): Formation {
  return pack(builders[name](aspect, createRandom(FORMATIONS.indexOf(name) * 97 + 5)), aspect);
}
