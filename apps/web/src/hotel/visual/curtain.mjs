// Each pleat keeps its own weave. As the carriers bunch up along the rail,
// neighbouring pleats occlude one another, leaving less of each face exposed.
const WIDTH = 1672, HEIGHT = 941;
const CELL = 152, DROP = 744;
const clamp = x => Math.max(0, Math.min(1, x));

async function load(name) {
  const image = new Image();
  image.src = "/hotel/curtain-" + name + ".webp";
  await image.decode();
  return image;
}

function wing(start, side, visible) {
  const travel = side < 0 ? start - 194 : 1570 - start;
  // In portrait much of the rail is off screen. Match the speed of the
  // visible edges, leaving the hidden part of the pull until the last third.
  const fraction = clamp((visible + 32) / travel);
  const pleats = [];
  for (let i = 0, at = 0; at < travel + 50; i++) {
    const phase = 2.39 * i + side;
    const width = 96 + 19 * Math.sin(phase);
    pleats.unshift({
      cell: i ? 1 + (i * 5 + side + 1) % 6 : 0,
      at, width, phase,
      // A small stack still hangs behind each leading edge as it exits.
      tucked: i * 23 + 3 * Math.sin(phase) * Math.min(1, i),
    });
    at += width;
  }
  return (ctx, atlas, progress) => {
    for (const { cell, at, width, phase, tucked } of pleats) {
      // The pull travels outwards along the rail, then down through the cloth.
      const delay = .025 + (side > 0 ? .018 : 0) + .14 * at / travel;
      const lag = .064 + .012 * Math.sin(phase);
      const position = time => {
        const t = clamp((time - delay) / (.90 - delay));
        const tail = clamp((t - .64) / .36);
        const eased = fraction * t * t * (3 - 2 * t) + (1 - fraction) * tail * tail * (3 - 2 * tail);
        return at + (travel + tucked - at) * eased;
      };
      const top = position(progress);
      const hem = position(progress - lag) + 6 * Math.sin(phase) * Math.min(1, at / 80);
      if (Math.min(top, hem) > travel + 10) continue;
      const span = width + 35;
      const x = start + side * (5 + top - 9 * span / CELL);
      // A heavy hem trails more than the centre. Join short sheared bands
      // exactly at their shared rows, without scaling the weave over time.
      const bands = 8, height = DROP / bands;
      let shift = 0;
      for (let j = 0; j < bands; j++) {
        const v = (j + 1) / bands;
        const next = (hem - top) * v * (.55 + .45 * v);
        ctx.setTransform(-side, 0, side * (next - shift) / height, 1,
          x + side * (span + shift), j * height);
        ctx.drawImage(atlas, cell * CELL, j * height, CELL, height, 0, 0, span, height);
        shift = next;
      }
    }
  };
}

export async function createCurtain(canvas, { seam }) {
  const [atlas, mask] = await Promise.all([load("folds"), load("mask")]);
  const frame = canvas.closest(".hotel-frame");
  // A skip or timeout can detach the canvas while the artwork decodes.
  if (!frame?.parentElement || !frame.offsetWidth) return () => {};
  const fabric = document.createElement("canvas");
  canvas.width = fabric.width = WIDTH;
  canvas.height = HEIGHT;
  fabric.height = DROP;
  const cloth = fabric.getContext("2d");
  const ctx = canvas.getContext("2d");
  if (!cloth || !ctx) throw new Error("No curtain canvas");
  const scale = WIDTH / frame.offsetWidth;
  const start = seam * WIDTH;
  const left = wing(start, -1, start + frame.offsetLeft * scale);
  const right = wing(start, 1, (frame.parentElement.clientWidth - frame.offsetLeft) * scale - start);
  const lamp = canvas.closest(".hotel-art");
  // The pool of amber light stays fixed as the linen passes through it.
  const light = ctx.createRadialGradient(174, 668, 30, 174, 668, 820);
  light.addColorStop(0, "#ffbf6c");
  light.addColorStop(.25, "#d78c48");
  light.addColorStop(.6, "#936943");
  light.addColorStop(1, "#645b52");
  let clear = true;
  return progress => {
    if (clear && progress >= 1) return;
    ctx.clearRect(0, 0, WIDTH, DROP);
    clear = progress >= 1;
    if (clear) return;
    cloth.resetTransform();
    cloth.clearRect(0, 0, WIDTH, DROP);
    left(cloth, atlas, progress);
    right(cloth, atlas, progress);
    ctx.fillStyle = lamp?.dataset.lit === "false" ? "#565363" : light;
    ctx.fillRect(0, 0, WIDTH, DROP);
    ctx.globalCompositeOperation = "multiply";
    ctx.drawImage(fabric, 0, 0);
    ctx.globalCompositeOperation = "destination-in";
    ctx.drawImage(fabric, 0, 0);
    ctx.drawImage(mask, 0, 0);
    ctx.globalCompositeOperation = "source-over";
  };
}
