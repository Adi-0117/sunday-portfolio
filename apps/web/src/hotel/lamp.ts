// The lamp on the desk. Whether it is on lives in `data-lamp` on <html>, so the room is right from
// the first paint; the choice is remembered on this device and says nothing about anyone's money.
// No React here: the root layout, a server component, reads the script.

const OFF = "sunday-lamp-off";

/** Runs before the first paint. */
export const LAMP_SCRIPT = `try{if(localStorage.getItem("${OFF}")!==null)document.documentElement.setAttribute("data-lamp","off")}catch(e){}`;

const listeners = new Set<() => void>();
export const watchLamp = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const lampIsOn = () => document.documentElement.dataset.lamp !== "off";

export function toggleLamp() {
  const off = lampIsOn();
  if (off) document.documentElement.dataset.lamp = "off";
  else delete document.documentElement.dataset.lamp;
  try {
    if (off) localStorage.setItem(OFF, "1");
    else localStorage.removeItem(OFF);
  } catch {}
  listeners.forEach((l) => l());
}
