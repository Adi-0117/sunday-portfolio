// Paints the topo map on a canvas. The heavy rendering (terrain, lighting, texture, contour
// tracing) runs in a Web Worker (topo.worker.ts → topo-render.ts); this file only puts the
// finished pixels on the canvas and strokes the lines at full screen sharpness.

import { LIGHT_2D, renderTopo, type TopoFrame } from "./topo-render";

const MAX_DPR = 2;

function paint(canvas: HTMLCanvasElement, f: TopoFrame) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
  canvas.width = Math.round(f.W * dpr);
  canvas.height = Math.round(f.H * dpr);

  // the lit surface
  const img = new ImageData(new Uint8ClampedArray(f.pixels), f.W, f.H);
  if (dpr === 1) {
    ctx.putImageData(img, 0, 0);
  } else {
    const tmp = document.createElement("canvas");
    tmp.width = f.W;
    tmp.height = f.H;
    tmp.getContext("2d")!.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(tmp, 0, 0, canvas.width, canvas.height);
  }

  // the contour lines
  const toPath = (segs: Float32Array) => {
    const p = new Path2D();
    for (let i = 0; i < segs.length; i += 4) {
      p.moveTo(segs[i] * dpr, segs[i + 1] * dpr);
      p.lineTo(segs[i + 2] * dpr, segs[i + 3] * dpr);
    }
    return p;
  };
  const normal = toPath(f.normal);
  const index = toPath(f.index);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  // carved shadow, falling away from the light
  ctx.save();
  ctx.translate(-LIGHT_2D[0] * 1.3 * dpr, -LIGHT_2D[1] * 1.3 * dpr);
  ctx.strokeStyle = "rgba(0, 0, 0, 0.7)";
  ctx.lineWidth = 1.8 * dpr;
  ctx.stroke(normal);
  ctx.lineWidth = 2.3 * dpr;
  ctx.stroke(index);
  ctx.restore();
  // crisp white lines, a little brighter toward the light
  const ink = ctx.createLinearGradient(canvas.width, 0, 0, canvas.height);
  ink.addColorStop(0, "rgba(246, 242, 236, 1)");
  ink.addColorStop(1, "rgba(246, 242, 236, 0.6)");
  ctx.strokeStyle = ink;
  ctx.globalAlpha = 0.42;
  ctx.lineWidth = 1.2 * dpr;
  ctx.stroke(normal);
  ctx.globalAlpha = 0.72;
  ctx.lineWidth = 1.6 * dpr;
  ctx.stroke(index);
  ctx.globalAlpha = 1;
  canvas.dataset.ready = "1"; // fades the map in (globals.css)
}

/** Draw on the canvas, and again whenever it changes size. Returns a stop function. */
export function startTopo(canvas: HTMLCanvasElement): () => void {
  let worker: Worker | null = null;
  try {
    worker = new Worker(new URL("./topo.worker.ts", import.meta.url));
  } catch {
    worker = null; // no workers: draw on the main thread instead
  }
  let latest = 0;
  if (worker)
    worker.onmessage = (e: MessageEvent<{ id: number; frame: TopoFrame }>) => {
      if (e.data.id === latest) paint(canvas, e.data.frame); // ignore sizes we've moved past
    };

  const request = () => {
    const r = canvas.getBoundingClientRect();
    const W = Math.max(2, Math.ceil(r.width));
    const H = Math.max(2, Math.ceil(r.height));
    latest++;
    if (worker) worker.postMessage({ id: latest, W, H });
    else paint(canvas, renderTopo(W, H));
  };

  request();
  // Redraw after resizing settles.
  let timer = 0;
  let lastW = canvas.clientWidth;
  let lastH = canvas.clientHeight;
  const ro = new ResizeObserver(() => {
    if (canvas.clientWidth === lastW && canvas.clientHeight === lastH) return;
    lastW = canvas.clientWidth;
    lastH = canvas.clientHeight;
    clearTimeout(timer);
    timer = window.setTimeout(request, 150);
  });
  ro.observe(canvas);
  return () => {
    clearTimeout(timer);
    ro.disconnect();
    worker?.terminate();
  };
}
