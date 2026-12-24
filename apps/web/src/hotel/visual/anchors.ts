import type { View } from "../views";

export const IMAGE = { w: 1672, h: 941 };
export type Anchor = { x: number; y: number; w: number; h: number };

export const FRAMING: Record<View, { posX: number; posY: number; mobilePosX: number }> = {
  arrival: { posX: .5, posY: .5, mobilePosX: .27 },
  home: { posX: .2, posY: .5, mobilePosX: .25 },
  window: { posX: .86, posY: .5, mobilePosX: .91 },
  desk: { posX: .4, posY: .48, mobilePosX: .42 },
};

// Measured on half-size proofs of the four supplied frames.
function rect(left: number, top: number, width: number, height: number): Anchor {
  return { x: left / 836, y: top / 470.5, w: width / 836, h: height / 470.5 };
}

export const ANCHORS: Record<View, Record<string, Anchor>> = {
  home: {
    folder: rect(30, 373.5, 110, 32),
    window: rect(467, 121, 281, 176),
    lamp: rect(38, 317, 84, 51),
    notebook: rect(198, 351, 115, 54),
    keycard: rect(333, 377, 56, 25),
  },
  arrival: {},
  window: {
    b1: rect(318, 287, 89, 56),
    b2: rect(525, 199, 14, 42),
    b3: rect(618, 185, 17, 54),
    b4: rect(680, 161, 17, 65),
    b5: rect(717, 185, 25, 56),
    b6: rect(777, 114, 21, 104),
    b7: rect(605, 248, 62, 54),
    b8: rect(741, 248, 45, 47),
  },
  desk: {
    lamp: rect(0, 134, 150, 110),
    notebook: rect(211, 211, 249, 153),
    keycard: rect(519, 275, 90, 74),
  },
};
