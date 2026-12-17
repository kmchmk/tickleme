/**
 * The "skin" under a stroking hand: a small WebGL layer over the stage that redraws ONLY the patch under the hand,
 * sampled from whatever is on screen (idle loop, a reaction clip, or the picture), slightly pressed in and dragged
 * along with the hand, then springs back when the hand lifts. Everything else stays the real video.
 *
 * The patch is limited to the body (the zone map) minus the chest and groin zones, so the background and those
 * areas never warp. Every layer of the stage stretches to the frame (object-fit: fill), so frame coordinates are
 * texture coordinates. Without WebGL this does nothing and only the hand shows.
 */

import type { Region } from "./types";

const VS = `attribute vec2 p; varying vec2 uv;
void main() { uv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5); gl_Position = vec4(p, 0.0, 1.0); }`;

// c: hand position, drag: how far the skin is pulled (uv units), press: 0..1 how far it is pressed in,
// r: patch radius as (x, y) in uv units (so the patch is round on screen).
const FS = `precision mediump float;
varying vec2 uv;
uniform sampler2D tex; uniform sampler2D mask;
uniform vec2 c; uniform vec2 drag; uniform vec2 r; uniform float press;
void main() {
  vec2 d = (uv - c) / r;
  float k = dot(d, d);
  if (k >= 1.0) discard;
  float f = (1.0 - k) * (1.0 - k);             // 1 at the centre, 0 at the rim, smooth
  vec2 src = uv - drag * f + (uv - c) * press * 0.18 * f;   // pulled along + pinched in under the palm
  float m = texture2D(mask, uv).r * texture2D(mask, src).r;
  if (m < 0.01) discard;
  vec3 col = texture2D(tex, src).rgb * (1.0 - press * 0.07 * f);   // a touch of shadow in the dent
  float a = m * smoothstep(1.0, 0.6, k);
  gl_FragColor = vec4(col * a, a);
}`;

export interface WarpState {
  x: number; // hand position, 0..1 of the frame
  y: number;
  dragX: number; // skin pull, in frame fractions
  dragY: number;
  press: number; // 0..1
}

export class SkinWarp {
  private gl: WebGLRenderingContext;
  private prog: WebGLProgram;
  private tex: WebGLTexture;
  private maskTex: WebGLTexture;
  private loc: Record<string, WebGLUniformLocation | null> = {};
  private hasMask = false;

  static create(canvas: HTMLCanvasElement): SkinWarp | null {
    try {
      const gl = canvas.getContext("webgl", { premultipliedAlpha: true, alpha: true, antialias: false, preserveDrawingBuffer: false });
      return gl && !gl.isContextLost() ? new SkinWarp(canvas, gl) : null;
    } catch {
      return null;
    }
  }

  private constructor(
    private canvas: HTMLCanvasElement,
    gl: WebGLRenderingContext,
  ) {
    this.gl = gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error("link");
    this.prog = prog;
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const p = gl.getAttribLocation(prog, "p");
    gl.enableVertexAttribArray(p);
    gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
    for (const n of ["tex", "mask", "c", "drag", "r", "press"]) this.loc[n] = gl.getUniformLocation(prog, n);
    this.tex = this.makeTex();
    this.maskTex = this.makeTex();
    gl.uniform1i(this.loc.tex, 0);
    gl.uniform1i(this.loc.mask, 1);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  private makeTex() {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return t;
  }

  /** Where the skin may move: the body's zones (frame percent), minus the ones left out. */
  setMask(regions: (Region | Region[])[]) {
    const size = 256;
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const g = c.getContext("2d")!;
    g.fillStyle = "#000";
    g.fillRect(0, 0, size, size);
    g.fillStyle = "#fff";
    for (const r of regions.flat()) {
      g.beginPath();
      if (r.shape === "rect") g.rect((r.x / 100) * size, (r.y / 100) * size, (r.w / 100) * size, (r.h / 100) * size);
      else r.points.forEach(([x, y], i) => (i ? g.lineTo : g.moveTo).call(g, (x / 100) * size, (y / 100) * size));
      g.fill();
    }
    // Soft edges, so the patch fades out at the body's outline (browsers without canvas filters get hard edges).
    const soft = document.createElement("canvas");
    soft.width = soft.height = size;
    const sg = soft.getContext("2d")!;
    sg.filter = "blur(2px)";
    sg.drawImage(c, 0, 0);
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.maskTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, soft);
    this.hasMask = true;
  }

  /** Keeps the drawing buffer at the frame's size on screen (capped, to stay cheap on phones). */
  private fit() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = Math.round(this.canvas.clientWidth * dpr);
    const h = Math.round(this.canvas.clientHeight * dpr);
    if (w && h && (this.canvas.width !== w || this.canvas.height !== h)) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  clear() {
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  /** Draws one frame of the patch. `radiusPx` is the patch radius in CSS pixels. Returns false if nothing drawn. */
  draw(source: HTMLVideoElement | HTMLImageElement | null, s: WarpState, radiusPx: number): boolean {
    this.fit();
    this.clear();
    if (!source || !this.hasMask) return false;
    const ready = source instanceof HTMLVideoElement ? source.readyState >= 2 && source.videoWidth > 0 : source.complete && source.naturalWidth > 0;
    if (!ready) return false;
    const gl = this.gl;
    try {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    } catch {
      return false; // e.g. a frame the browser will not hand over: just show the real video
    }
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    gl.uniform2f(this.loc.c, s.x, s.y);
    gl.uniform2f(this.loc.drag, s.dragX, s.dragY);
    gl.uniform2f(this.loc.r, radiusPx / w, radiusPx / h);
    gl.uniform1f(this.loc.press, s.press);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return true;
  }

  /** Stops drawing. The context itself is left alone: a canvas has only one, and the browser frees it with the canvas. */
  dispose() {
    this.clear();
  }
}
