// Draws the harbour: the clean plate with slow ripples, then the ferry's wake, reflection and hull.
// Transparent wherever the mask says the picture is not water, so the artwork beneath is untouched.
import { MAX_WAYPOINTS, paintedSlope, type Harbour, type Sailing, type Sprite } from "./harbour";

const VERTEX = `
attribute vec2 corner;
varying vec2 uv;
void main() {
  uv = corner;
  gl_Position = vec4(corner.x * 2.0 - 1.0, 1.0 - corner.y * 2.0, 0.0, 1.0);
}`;

const FRAGMENT = `
precision highp float;
varying vec2 uv;
uniform sampler2D plate, mask, hull, reflection, wake;
uniform vec4 crop;          // x, y, w, h in far-plane pixels
uniform float horizon, time, strength;
uniform vec4 ferry;         // x, y, scale, 1 when there is one
uniform float trail;        // wake visibility
uniform vec2 path[${MAX_WAYPOINTS}]; // the last point repeats to fill it
uniform float painted;      // slope of the wake as painted
uniform vec4 hullBox, reflectionBox, wakeBox; // w, h, anchor x, anchor y

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
vec4 sprite(sampler2D image, vec4 box, vec2 p) {
  vec2 at = ((p - ferry.xy) / ferry.z + box.zw) / box.xy;
  vec2 inside = step(vec2(0.0), at) * step(at, vec2(1.0));
  return texture2D(image, at) * inside.x * inside.y * ferry.w;
}
// The ferry's course at this x, so its wake lies on the water it really sailed.
float courseAt(float x) {
  float y = path[0].y;
  for (int i = 1; i < ${MAX_WAYPOINTS}; i++) {
    vec2 a = path[i - 1], b = path[i];
    if (b.x > a.x) y = mix(y, mix(a.y, b.y, clamp((x - a.x) / (b.x - a.x), 0.0, 1.0)), step(a.x, x));
  }
  return y;
}
// How far the wake at x must move from where it was painted relative to the hull. Averaged over a
// few points, which rounds off the corners between waypoints.
float bend(float x) {
  float y = courseAt(x - 24.0) + courseAt(x - 8.0) + courseAt(x + 8.0) + courseAt(x + 24.0);
  return y / 4.0 - ferry.y - painted * (x - ferry.x);
}
void main() {
  vec2 p = crop.xy + uv * crop.zw;
  vec2 water = texture2D(mask, uv).rg;
  float nearness = clamp((p.y - horizon) / (crop.y + crop.w - horizon), 0.0, 1.0);

  // Two fields of long, flat ripples drifting against each other at unrelated speeds. They pack
  // closer together towards the far shore.
  float row = (p.y - horizon) * (0.9 - 0.3 * nearness);
  float r = noise(vec2(p.x * 0.055 + time * 0.11, row - time * 0.23))
          + noise(vec2(p.x * 0.113 - time * 0.17, row * 1.7 - time * 0.13)) - 1.0;
  r *= strength;

  // Under one pixel, and only ever from water to water.
  vec2 shift = r * mix(0.12, 0.8, nearness) * vec2(1.0, 0.25) * water.r;
  vec2 from = uv + shift / crop.zw;
  vec3 still = texture2D(plate, uv).rgb;
  vec3 color = mix(still, texture2D(plate, from).rgb, texture2D(mask, from).r);
  // Lights on the water break up; dark water barely changes. Evenly both ways, so no overall shift.
  float lit = smoothstep(0.28, 0.6, dot(color, vec3(0.299, 0.587, 0.114)));
  color *= 1.0 + r * (0.05 * nearness + 0.3 * lit);

  // The hull stays level through a turn, so the wake leaves from its stern and only settles onto
  // the water it sailed a little way back.
  float stern = ferry.x - hullBox.z * ferry.z;
  float x = min(p.x, stern);
  vec2 along = p + shift - vec2(0.0, bend(x) - bend(stern) * (1.0 - smoothstep(0.0, 80.0, stern - x)));
  vec4 foam = sprite(wake, wakeBox, along) * clamp(1.0 + 0.35 * r, 0.0, 1.0) * trail;
  color = foam.rgb + color * (1.0 - foam.a);
  vec4 glow = sprite(reflection, reflectionBox, p + shift * 1.2) * clamp(1.0 - 0.15 * strength + 0.75 * r, 0.0, 1.0);
  color = glow.rgb + color * (1.0 - glow.a);

  vec4 boat = sprite(hull, hullBox, p) * water.g;
  gl_FragColor = vec4(clamp(color, 0.0, 1.0) * water.r * (1.0 - boat.a) + boat.rgb, water.r + boat.a - water.r * boat.a);
}`;

export type HarbourImages = {
  plate: TexImageSource;
  mask: TexImageSource;
  hull?: TexImageSource;
  reflection?: TexImageSource;
  wake?: TexImageSource;
};

/** Null when this machine can't do it well; the painting then stays as it is. */
export function createHarbourRenderer(canvas: HTMLCanvasElement, art: Harbour, images: HarbourImages) {
  const gl = canvas.getContext("webgl", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "low-power",
    failIfMajorPerformanceCaveat: true,
  });
  if (!gl) return null;
  const release = () => gl.getExtension("WEBGL_lose_context")?.loseContext();
  const precise = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type);
    if (!shader) break;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!precise?.precision || !gl.getProgramParameter(program, gl.LINK_STATUS)) {
    release();
    return null;
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, "corner");
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);

  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  const at = (name: string) => gl.getUniformLocation(program, name);
  const empty = new ImageData(1, 1);
  (["plate", "mask", "hull", "reflection", "wake"] as const).forEach((name, unit) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, wrap, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, images[name] ?? empty);
    gl.uniform1i(at(name), unit);
  });
  const { crop, ferry } = art;
  gl.uniform4f(at("crop"), crop.x, crop.y, crop.w, crop.h);
  gl.uniform1f(at("horizon"), art.horizon);
  const box = (name: string, s?: Sprite) => gl.uniform4f(at(name), s?.w ?? 1, s?.h ?? 1, s?.anchor.x ?? 0, s?.anchor.y ?? 0);
  box("hullBox", ferry?.hull);
  box("reflectionBox", ferry?.reflection);
  box("wakeBox", ferry?.wake);
  if (ferry) {
    const points = Array.from({ length: MAX_WAYPOINTS }, (_, i) => ferry.path[Math.min(i, ferry.path.length - 1)]);
    gl.uniform2fv(at("path"), points.flatMap((p) => [p.x, p.y]));
    gl.uniform1f(at("painted"), paintedSlope(ferry));
  }
  const [time, strength, where, trail] = [at("time"), at("strength"), at("ferry"), at("trail")];

  return {
    /** False if nothing reached the canvas. */
    draw(elapsedMs: number, boat: Sailing | null): boolean {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform1f(time, elapsedMs / 1000);
      // The first frame is the painting; the water then wakes up over a couple of seconds.
      const k = Math.min(1, elapsedMs / 2500);
      gl.uniform1f(strength, k * k * (3 - 2 * k));
      gl.uniform4f(where, boat?.x ?? 0, boat?.y ?? 0, boat?.scale ?? 1, boat ? 1 : 0);
      gl.uniform1f(trail, boat?.trail ?? 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      return !gl.isContextLost();
    },
    healthy: () => !gl.isContextLost() && gl.getError() === gl.NO_ERROR,
    release,
  };
}
