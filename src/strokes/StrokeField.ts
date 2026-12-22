import {
  buildFormation,
  COUNT,
  FORMATIONS,
  type Formation,
  type FormationName,
  PORTRAIT_ASPECT,
} from "./formations";
import { fragmentShader, vertexShader } from "./shaders";

const TEX_WIDTH = 200;
const TEX_HEIGHT = COUNT / TEX_WIDTH;

/** Where a formation sits in the viewport, in CSS pixels. */
export interface Region {
  x: number;
  y: number;
  width: number;
  height: number;
}
export type Regions = Record<FormationName, Region>;

export interface FrameState {
  /** Position in FORMATIONS; 2.5 is halfway between the third and the fourth. */
  stage: number;
  time: number;
}

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("Could not create shader");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) ?? "Shader failed to compile");
  }
  return shader;
}

/** Draws all 20,000 strokes in a single instanced call. */
export class StrokeField {
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly uniforms = new Map<string, WebGLUniformLocation | null>();
  private readonly textures: { geometry: WebGLTexture; style: WebGLTexture };
  private frames: number[] = [];
  private readonly builtAspects = new Map<FormationName, number>();

  constructor(
    private readonly canvas: HTMLCanvasElement,
    palette: { ink: string; chalk: string; pink: string },
    portrait: Formation,
  ) {
    const gl = canvas.getContext("webgl2", {
      alpha: true,
      antialias: false,
      depth: false,
      powerPreference: "low-power",
    });
    if (!gl) throw new Error("WebGL2 is unavailable");
    this.gl = gl;

    const program = gl.createProgram();
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, vertexShader));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragmentShader));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) ?? "Program failed to link");
    }
    this.program = program;
    gl.useProgram(program);
    gl.bindVertexArray(gl.createVertexArray());
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    this.textures = { geometry: this.createLayers(0), style: this.createLayers(1) };
    gl.uniform1i(this.uniform("uGeometry"), 0);
    gl.uniform1i(this.uniform("uStyle"), 1);
    gl.uniform3fv(
      this.uniform("uPalette"),
      [palette.ink, palette.chalk, palette.pink].flatMap(toRgb),
    );
    this.upload("portrait", portrait);
  }

  resize(regions: Regions, options: { fadeDown: boolean }): void {
    const { gl, canvas } = this;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    gl.viewport(0, 0, canvas.width, canvas.height);

    this.frames = FORMATIONS.flatMap((name) => {
      const region = regions[name];
      const aspect = name === "portrait" ? PORTRAIT_ASPECT : region.width / region.height;
      // Formations are composed for a given shape; rebuild when it really changes.
      const built = this.builtAspects.get(name);
      if (name !== "portrait" && (!built || Math.abs(built / aspect - 1) > 0.02)) {
        this.upload(name, buildFormation(name, aspect));
        this.builtAspects.set(name, aspect);
      }
      return [region.x, region.y, region.height, aspect];
    });
    gl.uniform1f(this.uniform("uFadeDown"), options.fadeDown ? 1 : 0);
    gl.uniform1f(this.uniform("uPixelRatio"), ratio);
    gl.uniform2f(this.uniform("uResolution"), width, height);
  }

  /** Moves a formation vertically, so it can scroll along with its section. */
  moveTo(name: FormationName, y: number): void {
    this.frames[FORMATIONS.indexOf(name) * 4 + 1] = y;
  }

  draw({ stage, time }: FrameState): void {
    const { gl } = this;
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform4fv(this.uniform("uFrames"), this.frames);
    gl.uniform1f(this.uniform("uStage"), stage);
    gl.uniform1f(this.uniform("uTime"), time);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, COUNT);
  }

  private uniform(name: string): WebGLUniformLocation | null {
    if (!this.uniforms.has(name)) {
      this.uniforms.set(name, this.gl.getUniformLocation(this.program, name));
    }
    return this.uniforms.get(name) ?? null;
  }

  private createLayers(unit: number): WebGLTexture {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA32F, TEX_WIDTH, TEX_HEIGHT, FORMATIONS.length);
    for (const pname of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) {
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, pname, gl.NEAREST);
    }
    return texture;
  }

  private upload(name: FormationName, formation: Formation): void {
    const { gl } = this;
    const layer = FORMATIONS.indexOf(name);
    const layers = [
      [this.textures.geometry, formation.geometry],
      [this.textures.style, formation.style],
    ] as const;
    layers.forEach(([texture, data], unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
      gl.texSubImage3D(
        gl.TEXTURE_2D_ARRAY,
        0,
        0,
        0,
        layer,
        TEX_WIDTH,
        TEX_HEIGHT,
        1,
        gl.RGBA,
        gl.FLOAT,
        data,
      );
    });
  }
}

/** Accepts any CSS color; build tools rewrite them freely (#ffffff becomes #fff). */
function toRgb(color: string): number[] {
  const context = document.createElement("canvas").getContext("2d");
  if (!context) throw new Error("2D canvas is unavailable");
  context.fillStyle = color.trim();
  context.fillRect(0, 0, 1, 1);
  return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((c) => c / 255);
}
