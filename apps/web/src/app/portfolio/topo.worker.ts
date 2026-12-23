// Renders the topo map off the main thread, so the page stays responsive while it draws.
import { renderTopo } from "./topo-render";

self.onmessage = (e: MessageEvent<{ id: number; W: number; H: number }>) => {
  const { id, W, H } = e.data;
  const f = renderTopo(W, H);
  (self as unknown as Worker).postMessage({ id, frame: f }, [f.pixels.buffer, f.normal.buffer, f.index.buffer]);
};
