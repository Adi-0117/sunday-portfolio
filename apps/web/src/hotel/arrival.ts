// Arriving at Home: curtains open once, then the room is the guest's. No DOM needed to import this.
//
// `data-arrival` on <html> is the whole state: "first" or "again" while it runs, gone when it is
// over. Whoever removes it ends it, and everything else (CSS, the curtain, the pan) follows.

import type { Size } from "./views";

export const ARRIVAL_END = "sunday:arrival-end";

/** Milliseconds. `hold` is the most the curtains wait, closed, for the harbour. `welcome` is when the line appears; it fades itself out (shell.css). */
export const ARRIVAL = {
  first: { hold: 300, open: 2200, welcome: 2400, end: 3400 },
  again: { hold: 0, open: 420, welcome: Infinity, end: 420 },
} as const;
export type ArrivalKind = keyof typeof ARRIVAL;

/** How long the pictures may take, from the start of the page, before Home simply appears. */
const PATIENCE = { first: 2500, again: 1200 };

/**
 * Runs before the first paint, so an open window is never seen first, and before the app loads, so
 * Skip and Escape always work. Only a page load of /home counts: not a refresh, going back, or
 * coming from another page in this tab. Anything unexpected leaves plain Home.
 */
export const ARRIVAL_SCRIPT = `(function(){try{
var d=document,r=d.documentElement;
if(d.hidden||d.prerendering)return;
var seen=sessionStorage.getItem("sunday-arrived");
sessionStorage.setItem("sunday-arrived","1");
var nav=performance.getEntriesByType("navigation")[0];
if(seen||location.pathname!=="/home"||(nav&&nav.type!=="navigate")||localStorage.getItem("sunday-motion-paused")!==null||matchMedia("(prefers-reduced-motion: reduce)").matches)return;
var kind=localStorage.getItem("sunday-welcomed")?"again":"first";
localStorage.setItem("sunday-welcomed","1");
function end(){
if(!r.hasAttribute("data-arrival"))return;
var skip=d.activeElement&&d.activeElement.matches("[data-arrival-skip]");
["data-arrival","data-arrival-on","data-arrival-welcome"].forEach(function(a){r.removeAttribute(a)});
r.setAttribute("data-arrived","");
setTimeout(function(){r.removeAttribute("data-arrived")},500);
d.removeEventListener("keydown",key,true);d.removeEventListener("click",click,true);
if(skip){var m=d.querySelector(".home-bar button");if(m)m.focus()}
}
function key(e){if(e.key==="Escape"){e.preventDefault();e.stopPropagation();end()}}
function click(e){if(e.target.closest&&e.target.closest("[data-arrival-skip]")){e.preventDefault();e.stopPropagation();end()}}
d.addEventListener("keydown",key,true);d.addEventListener("click",click,true);
d.addEventListener("visibilitychange",function(){if(d.hidden)end()});
addEventListener("${ARRIVAL_END}",end);
setTimeout(function(){if(!r.hasAttribute("data-arrival-on"))end()},Math.max(0,${JSON.stringify(PATIENCE)}[kind]-performance.now()));
r.setAttribute("data-arrival",kind);
}catch(e){document.documentElement.removeAttribute("data-arrival")}})()`;

const CENTRE = 0.52; // the middle of the window in the painting
/**
 * Where the curtains meet, as a fraction of the painting: the middle of the window, or of what can
 * be seen when a narrow screen crops that away. `left` is where the frame starts on the stage.
 */
export function seamFor(stage: Size, frame: { left: number; w: number }): number {
  const from = -frame.left / frame.w;
  const width = stage.w / frame.w;
  const clear = width * 0.25;
  return CENTRE >= from + clear && CENTRE <= from + width - clear ? CENTRE : from + width / 2;
}
