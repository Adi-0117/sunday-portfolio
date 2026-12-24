// The one sheet of paper in the folder. Opening the full Portfolio carries the summary across the
// room and it becomes the page; going Home from there puts it back. The room stays live throughout:
// a frozen snapshot (a view transition) would hold everything still while the page loads.
//
// Decoration over ordinary navigation. The route changes at once, the real page is always
// underneath, and whatever happens the sheet never covers it for longer than PATIENCE. Until there is
// a page to open, the note stays where it is, readable.

import { PORTFOLIO_NOTE } from "./hotspots";

/** The longest the paper waits for figures before showing the page as it is, still loading. */
const PATIENCE_MS = 1100;
/** How long it stays ready for a page that is slow to arrive. After that the page just appears. */
const ARRIVAL_MS = 5000;
const GROW_MS = 340;
const SETTLE_MS = 230;
const AWAY_MS = 440;
const EASE = "cubic-bezier(.22,.75,.25,1)";

let current: AbortController | undefined;

/** Resolves with what `look` finds, or null once it is too late or no longer wanted. */
function find<T>(look: () => T | null | undefined | false, signal: AbortSignal, patience = PATIENCE_MS): Promise<T | null> {
  const started = performance.now();
  return new Promise((resolve) => {
    const settle = (found: T | null) => {
      clearInterval(timer);
      changes.disconnect();
      resolve(found);
    };
    const check = () => {
      const found = signal.aborted ? null : look();
      if (found) settle(found);
      else if (signal.aborted || performance.now() - started > patience) settle(null);
    };
    // A change to the page is seen before it is painted, so there is no frame without the paper.
    // The timer covers what is only a matter of time; animation frames would stop in a hidden tab.
    const changes = new MutationObserver(check);
    changes.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["style", "aria-busy"] });
    const timer = setInterval(check, 16);
    check();
  });
}

const shown = (selector: string) => {
  const el = document.querySelector<HTMLElement>(selector);
  return el?.checkVisibility() ? el : null;
};
const settled = (a: Animation) => a.finished.then(() => {}, () => {});

type Box = { left: number; top: number; width: number; height: number };
const px = ({ left, top, width, height }: Box) => ({ left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
/** The part of a page's sheet that is on screen. While it is `loading` it is still short: go past the bottom. */
function onScreen(el: HTMLElement, loading = false): Box {
  const r = el.getBoundingClientRect();
  const top = Math.max(r.top, 0);
  const below = innerHeight + 24;
  return { left: r.left, top, width: r.width, height: Math.max(0, (loading ? below : Math.min(r.bottom, below)) - top) };
}

/** Lay a blank sheet over `at`, run the move, and clear up however it ends. */
async function carry(at: Box, mark: { unfold: "wait" } | { fold: "" }, move: (layer: HTMLElement, paper: HTMLElement, signal: AbortSignal) => Promise<void>) {
  current?.abort();
  const control = (current = new AbortController());
  const root = document.documentElement;
  const layer = document.createElement("div");
  layer.className = "hotel-carry";
  layer.setAttribute("aria-hidden", "true");
  const paper = document.createElement("div");
  paper.className = "hotel-carry-paper";
  Object.assign(paper.style, px(at));
  layer.append(paper);
  document.body.append(layer);
  Object.assign(root.dataset, mark);
  const stop = () => control.abort();
  addEventListener("popstate", stop);
  control.signal.addEventListener("abort", () => layer.remove());
  try {
    await move(layer, paper, control.signal);
  } finally {
    removeEventListener("popstate", stop);
    layer.remove();
    if (current === control) {
      delete root.dataset.unfold;
      delete root.dataset.fold;
    }
  }
}

/** Lift a line of text off the note so it can travel by itself, at one size and in one piece. */
function lift(layer: HTMLElement, from: HTMLElement | null) {
  if (!from) return null;
  const at = from.getBoundingClientRect();
  const style = getComputedStyle(from);
  const line = document.createElement("span");
  line.textContent = from.textContent;
  Object.assign(line.style, {
    // One by one: the shorthand comes back empty once figures are set in tabular numerals.
    fontFamily: style.fontFamily,
    fontSize: style.fontSize,
    fontWeight: style.fontWeight,
    lineHeight: style.lineHeight,
    letterSpacing: style.letterSpacing,
    fontVariantNumeric: style.fontVariantNumeric,
    color: style.color,
    left: `${at.left}px`,
    top: `${at.top}px`,
  });
  layer.append(line);
  return {
    to(target: HTMLElement | null, ms: number) {
      if (!target) return settled(line.animate({ opacity: 0 }, { duration: 120, fill: "forwards" }));
      const end = target.getBoundingClientRect();
      const scale = parseFloat(getComputedStyle(target).fontSize) / parseFloat(style.fontSize);
      return settled(
        line.animate(
          { transform: `translate(${end.left - at.left}px, ${end.top - at.top}px) scale(${scale})` },
          { duration: ms, easing: EASE, fill: "forwards" },
        ),
      );
    },
  };
}

/** The summary grows into the full statement. `go` changes the route. */
export function unfoldSheet(go: () => void) {
  const note = document.getElementById(PORTFOLIO_NOTE);
  if (!note?.checkVisibility()) return go();
  // The second click of a double click: the page is already on its way.
  if (document.documentElement.dataset.unfold === "wait") return;
  void carry(note.getBoundingClientRect(), { unfold: "wait" }, async (layer, paper, signal) => {
    const title = lift(layer, note.querySelector(".statement-title"));
    const total = lift(layer, note.querySelector(".statement-total"));
    go();
    const page = await find(() => shown('main[data-page="portfolio"]'), signal, ARRIVAL_MS);
    if (!page) return;
    document.documentElement.dataset.unfold = "";
    const started = performance.now();
    const grown = settled(paper.animate(px(onScreen(page, true)), { duration: GROW_MS, easing: EASE, fill: "forwards" }));
    void title?.to(page.querySelector<HTMLElement>("h1"), GROW_MS);
    const figures = find(() => !page.querySelector("[aria-busy=true]") && performance.now() - started > GROW_MS * 0.7, signal);
    const [ready] = await Promise.all([figures, grown]);
    if (signal.aborted) return;
    // The page's own ink comes up through the paper, all but the two lines still on their way.
    document.documentElement.dataset.unfold = "ink";
    await Promise.all([
      settled(paper.animate({ opacity: 0 }, { duration: SETTLE_MS - 60, delay: 110, easing: "ease-out", fill: "both" })),
      total?.to(ready ? page.querySelector<HTMLElement>(".statement-total") : null, SETTLE_MS),
    ]);
  });
}

/** The statement goes back in the folder, or to the Portfolio control where the folder is cropped away. */
export function putSheetAway(go: () => void) {
  const page = shown('main[data-page="portfolio"]');
  if (!page) return go();
  void carry(onScreen(page), { fold: "" }, async (_, paper, signal) => {
    void paper.animate({ opacity: [0, 1] }, { duration: 90 });
    go();
    const started = performance.now();
    const target = await find(() => {
      if (!shown("main.hotel-home")) return null;
      const folder = shown('.hotel-spot[data-anchor="folder"]');
      return folder ?? (performance.now() - started > 260 ? shown(".hotel-portfolio") : null);
    }, signal);
    if (!target) return;
    const end = target.getBoundingClientRect();
    // Narrower than the folder, and gone as it passes the flap.
    const slot = { left: end.left + end.width * 0.14, top: end.top + end.height * 0.1, width: end.width * 0.72, height: end.height * 0.4 };
    await settled(
      paper.animate([{ opacity: 1, easing: "cubic-bezier(.45,0,.25,1)" }, { opacity: 1, offset: 0.72 }, { ...px(slot), opacity: 0 }], {
        duration: AWAY_MS,
        fill: "forwards",
      }),
    );
  });
}
