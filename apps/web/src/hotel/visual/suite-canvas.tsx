"use client";

import { useEffect, useRef, type CSSProperties } from "react";

import { joinMotion } from "../motion";
import { suiteAt, type Suite } from "../suite";
import { IMAGE } from "./anchors";

/** The upper suite, in the painting. */
const CROP = { x: 206, y: 296, w: 90, h: 112 };
const SHARP = 2;
/** The glass between the mullions, and where the bed and chair begin to hide anyone behind them. */
const PANES = [
  [213, 7],
  [224, 36],
  [265, 24],
] as const;
const FURNITURE = 380;

const share = (n: number, of: number) => `${(n / of) * 100}%`;

/**
 * On the near plane, in front of the hotel it belongs to. Drawn dark against the lit curtains, in
 * the painted guest's own tone. Any failure leaves the painting.
 */
export function SuiteCanvas({ style }: { style?: CSSProperties }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const c = canvas.getContext("2d");
    if (!c) return;
    let still = "";
    const motion = joinMotion((elapsed) => {
      const now = suiteAt(elapsed / 1000);
      // Nothing changes for minutes at a time: leave the canvas alone.
      const next = now.guest ? "" : String(now.lamp);
      if (next && next === still) return;
      still = next;
      draw(c, now);
    });
    return () => {
      motion.leave();
      c.clearRect(0, 0, CROP.w * SHARP, CROP.h * SHARP);
    };
  }, []);

  return (
    <canvas
      ref={ref}
      width={CROP.w * SHARP}
      height={CROP.h * SHARP}
      className="hotel-suite"
      style={{
        position: "absolute",
        left: share(CROP.x, IMAGE.w),
        top: share(CROP.y, IMAGE.h),
        width: share(CROP.w, IMAGE.w),
        height: share(CROP.h, IMAGE.h),
        ...style,
      }}
    />
  );
}

function draw(c: CanvasRenderingContext2D, { guest, lamp }: Suite) {
  c.setTransform(SHARP, 0, 0, SHARP, -CROP.x * SHARP, -CROP.y * SHARP);
  c.clearRect(CROP.x, CROP.y, CROP.w, CROP.h);
  c.save();
  c.beginPath();
  for (const [x, w] of PANES) c.rect(x, 301, w, 104);
  c.clip();
  if (guest) figure(c, guest);
  if (lamp < 1) {
    c.globalAlpha = 1 - lamp;
    // The room without that lamp: darkest around the shade, still lit from the curtain side.
    const dusk = c.createRadialGradient(238, 364, 2, 238, 364, 58);
    dusk.addColorStop(0, "rgb(33 20 14 / .74)");
    dusk.addColorStop(0.55, "rgb(33 20 14 / .5)");
    dusk.addColorStop(1, "rgb(33 20 14 / .1)");
    c.fillStyle = dusk;
    c.fillRect(224, CROP.y, CROP.w, CROP.h); // the far lamp, in the first pane, stays on
    c.fillStyle = "rgb(82 55 35 / .84)";
    c.fillRect(231.5, 358, 12.5, 11.5);
  }
  c.restore();
}

function figure(c: CanvasRenderingContext2D, { x, facing, stride, reach }: NonNullable<Suite["guest"]>) {
  c.save();
  // Behind the bed on the left and the chair on the right; the floor shows between them.
  c.beginPath();
  c.rect(CROP.x, CROP.y, CROP.w, FURNITURE - CROP.y);
  c.rect(264, FURNITURE, 17, 21);
  c.clip();
  const walking = stride > 0 ? 1 : 0;
  const swing = Math.sin(stride * Math.PI) * walking;
  c.translate(x, 400 - (1 - Math.abs(swing)) * 0.6);
  c.scale(facing, 1);
  c.rotate(0.025 * walking + 0.05 * reach);
  c.filter = "blur(0.7px)"; // the softness of the glass and the paint
  c.globalAlpha = 0.93;
  c.fillStyle = c.strokeStyle = "#2b1c15";
  c.lineCap = c.lineJoin = "round";
  const limb = (width: number, ...points: [number, number][]) => {
    c.lineWidth = width;
    c.beginPath();
    for (const [px, py] of points) c.lineTo(px, py);
    c.stroke();
  };

  // Legs from the hip; the one behind bends as it comes through.
  for (const side of [1, -1]) {
    const a = swing * side * 0.36;
    const bend = Math.max(0, -swing * side) * 0.5;
    const knee: [number, number] = [Math.sin(a) * 13 + 0.6, -26 + Math.cos(a) * 13];
    limb(4.2, [0, -27], knee, [knee[0] + Math.sin(a - bend) * 13, knee[1] + Math.cos(a - bend) * 13]);
  }
  // Back and chest: narrow from the side, fullest at the shoulder blade.
  c.beginPath();
  c.moveTo(-1.6, -47.4);
  c.bezierCurveTo(-4.9, -45.6, -4.7, -38, -3.5, -32);
  c.quadraticCurveTo(-3.6, -28, -3.1, -24);
  c.lineTo(3, -24);
  c.quadraticCurveTo(3.1, -30, 2.9, -33);
  c.bezierCurveTo(4, -38, 4, -44, 1.6, -47.2);
  c.closePath();
  c.fill();
  // Neck set forward, head with a nape and a face rather than a ball.
  limb(2.7, [-0.4, -46.4], [0.7, -50]);
  c.beginPath();
  c.ellipse(1.1, -52.6, 2.5, 3.3, 0.22, 0, Math.PI * 2);
  c.fill();
  c.beginPath();
  c.ellipse(0.2, -53.7, 2.7, 2.5, -0.1, 0, Math.PI * 2);
  c.fill();
  // The near arm swings against the legs; at the lamp it reaches down to the switch.
  const upper = swing * -0.34 + reach * 0.72;
  const fore = upper + 0.22 + reach * 0.28;
  const elbow: [number, number] = [-0.6 + Math.sin(upper) * 9, -44.4 + Math.cos(upper) * 9];
  limb(2.3, [-0.6, -44.4], elbow, [elbow[0] + Math.sin(fore) * 8.6, elbow[1] + Math.cos(fore) * 8.6]);
  c.restore();
}
