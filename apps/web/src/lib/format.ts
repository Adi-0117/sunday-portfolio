import type { Return } from "./returns";

const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});
const inr2 = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 2,
});
const num = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 });

/** ₹1,23,456 (Indian digit grouping). */
export const rupees = (n: number) => inr.format(n);
export const rupees2 = (n: number) => inr2.format(n);
export const quantity = (n: number) => num.format(n);

export const signedRupees = (n: number) => (n >= 0 ? "+" : "−") + inr.format(Math.abs(n));

export const pct = (x: number, digits = 1) =>
  `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(digits)}%`;

export const share = (x: number) => `${(x * 100).toFixed(x < 0.1 ? 1 : 0)}%`;

export function returnLabel(r: Return | null) {
  if (!r) return { text: "—", hint: "No purchase history yet" };
  return r.annualised
    ? { text: `${pct(r.value)} /yr`, hint: "XIRR: yearly return that accounts for when each SIP went in" }
    : { text: pct(r.value), hint: "Gain so far. Not annualised: held under a year" };
}

const dateFmt = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
export const shortDate = (iso: string) => dateFmt.format(new Date(iso + "T00:00:00Z"));
