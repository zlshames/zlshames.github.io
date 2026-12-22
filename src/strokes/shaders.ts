import { FORMATIONS } from "./formations";

const LAYERS = FORMATIONS.length;

/**
 * Each stroke is one instanced quad. The vertex shader reads where the stroke
 * sits in the current and next formation, and blends between the two.
 */
export const vertexShader = /* glsl */ `#version 300 es
precision highp float;
precision highp sampler2DArray;

uniform sampler2DArray uGeometry;
uniform sampler2DArray uStyle;
uniform vec4 uFrames[${LAYERS}]; // offset x, offset y, scale, aspect (css px)
uniform vec3 uPalette[3];
uniform vec2 uResolution;        // css px
uniform float uStage;
uniform float uTime;
uniform float uFadeDown;         // 1: noise thins toward the bottom, 0: toward the left
uniform float uPixelRatio;

out vec2 vLocal;
out vec2 vHalf;
out vec3 vColor;
out float vAlpha;

const float PI = 3.14159265;

float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }

struct Stroke { vec2 position; float angle; vec2 size; vec3 color; };

Stroke read(int layer, ivec2 cell, float seed) {
  vec4 g = texelFetch(uGeometry, ivec3(cell, layer), 0);
  vec4 s = texelFetch(uStyle, ivec3(cell, layer), 0);
  vec4 frame = uFrames[layer];
  vec2 p = g.xy;
  float angle = g.z;
  float scale = 1.0;

  if (layer == 1) { // noise drifts
    float x = fract(s.w - uTime * (0.012 + 0.03 * seed));
    p.x = x * frame.w;
    angle += sin(uTime * 0.7 + seed * 40.0) * 0.6;
    float acrossFade = smoothstep(0.02, 0.5, x);
    float downFade = 1.0 - smoothstep(0.62, 1.0, p.y);
    scale = mix(acrossFade, downFade, uFadeDown);
    scale *= step(seed * 0.9, scale + 0.05);
  }
  if (s.z >= 0.0 && layer >= 2 && layer <= 4) { // pulses along links
    float wave = fract(s.z - uTime * 0.35);
    scale *= 1.0 + (layer == 4 ? 0.35 : 1.1) * smoothstep(0.86, 1.0, wave);
  }
  return Stroke(
    frame.xy + p * frame.z,
    angle,
    vec2(g.w, s.x) * frame.z * scale,
    uPalette[int(s.y + 0.5)]
  );
}

void main() {
  ivec2 cell = ivec2(gl_InstanceID % 200, gl_InstanceID / 200);
  float seed = hash(float(gl_InstanceID) + 1.0);
  float seedB = hash(float(gl_InstanceID) + 7919.0);

  int from = int(clamp(floor(uStage), 0.0, float(${LAYERS - 1})));
  int to = min(from + 1, ${LAYERS - 1});
  float t = clamp(uStage - float(from), 0.0, 1.0);
  t = smoothstep(seed * 0.4, seed * 0.4 + 0.6, t);

  Stroke a = read(from, cell, seed);
  Stroke b = read(to, cell, seed);

  // Strokes have no head or tail, so turn whichever way is shorter.
  float turn = b.angle - a.angle;
  turn -= PI * round(turn / PI);

  float airborne = sin(PI * t);
  float drift = (seedB * 2.0 - 1.0);
  float heading = 6.2831 * seedB + (a.position.x + a.position.y) * 0.004;
  vec2 position = mix(a.position, b.position, t)
    + vec2(cos(heading), sin(heading)) * airborne * min(uResolution.x, uResolution.y) * 0.07 * seed;
  float angle = a.angle + turn * t + airborne * drift * 1.8;
  vec2 size = mix(a.size, b.size, t);

  // Sub-pixel strokes keep a minimum width and lose opacity instead.
  float minWidth = 1.0 / uPixelRatio;
  float width = max(size.y, minWidth);
  vAlpha = clamp(size.y / minWidth, 0.0, 1.0);
  vHalf = vec2(max(size.x, width), width) * 0.5;

  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  vLocal = corner * (vHalf + minWidth);
  float c = cos(angle);
  float s = sin(angle);
  vec2 world = position + vec2(c * vLocal.x - s * vLocal.y, s * vLocal.x + c * vLocal.y);
  vec2 clip = world / uResolution * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  vColor = mix(a.color, b.color, t);
}
`;

/** A round-capped line, antialiased from its distance field. */
export const fragmentShader = /* glsl */ `#version 300 es
precision highp float;
in vec2 vLocal;
in vec2 vHalf;
in vec3 vColor;
in float vAlpha;
uniform float uPixelRatio;
out vec4 outColor;

void main() {
  vec2 q = vec2(max(abs(vLocal.x) - (vHalf.x - vHalf.y), 0.0), vLocal.y);
  float d = (length(q) - vHalf.y) * uPixelRatio;
  float alpha = clamp(0.5 - d, 0.0, 1.0) * vAlpha;
  outColor = vec4(vColor * alpha, alpha);
}
`;
