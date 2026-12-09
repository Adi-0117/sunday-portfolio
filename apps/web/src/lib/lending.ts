// Debt look-through: who your debt funds lend your money to, and how safe the ratings say
// those borrowers are. Pure functions (runs under `node --test`).

import type { ConstituentInput, FundInput } from "./lookthrough";

export type Grade = "sovereign" | "top_short" | "aaa" | "aa" | "below_aa" | "unrated";

export const GRADE_LABEL: Record<Grade, string> = {
  sovereign: "Government (sovereign)",
  top_short: "Top short-term rating (A1+)",
  aaa: "Top long-term rating (AAA)",
  aa: "AA",
  below_aa: "Below AA",
  unrated: "Not rated in the disclosure",
};

const GRADE_ORDER: Grade[] = ["sovereign", "top_short", "aaa", "aa", "below_aa", "unrated"];

export type Borrower = { name: string; grade: Grade; amount: number; papers: number };
export type Lending = {
  total: number;
  grades: { grade: Grade; amount: number }[];
  borrowers: Borrower[]; // largest first
  funds: string[]; // names of the funds this covers
};

/** "CRISIL - A1+" -> top_short; "Sovereign" -> sovereign; "ICRA - AA-" -> aa. */
export function gradeOf(rating: string | null, name = ""): Grade {
  const r = (rating ?? "").toUpperCase();
  if (r.includes("SOVEREIGN") || /\b(T-?BILL|TBILL|GOVERNMENT SECURIT|GOI|SDL)\b/i.test(name)) return "sovereign";
  if (/A1\+/.test(r)) return "top_short";
  if (/\bAAA\b/.test(r)) return "aaa";
  if (/\bAA[+-]?(?![A-Z])/.test(r)) return "aa";
  if (/\b(A[+-]?|A[1-4]|BBB[+-]?|BB[+-]?|B[+-]?|C|D)\b/.test(r)) return "below_aa";
  return "unrated";
}

/** One name per borrower: drop footnote marks and legal suffix noise; all T-bills are one borrower. */
export function borrowerName(name: string): string {
  if (/\b(T-?BILL|TBILL)\b/i.test(name)) return "Government of India (Treasury bills)";
  if (/\bGOI\b|Government Securit/i.test(name)) return "Government of India (bonds)";
  if (/\bSDL\b|State Development Loan/i.test(name)) return "State governments (SDLs)";
  return name
    .replace(/[\^*#]+/g, "")
    .replace(/\s+/g, " ")
    .replace(/\b(Limited|Ltd\.?)$/i, "Ltd")
    .replace(/\bltd\b/gi, "Ltd")
    .trim();
}

export function lending(funds: FundInput[], constituents: ConstituentInput[]): Lending {
  const value = new Map(funds.map((f) => [f.isin, f]));
  const byName = new Map<string, Borrower>();
  const grades = new Map<Grade, number>();
  const used = new Set<string>();
  let total = 0;
  for (const c of constituents) {
    const f = value.get(c.fundIsin);
    if (!f || c.assetType !== "debt") continue;
    const amount = f.value * c.pctNav;
    const grade = gradeOf(c.industry, c.name);
    const name = borrowerName(c.name);
    const b = byName.get(name) ?? { name, grade, amount: 0, papers: 0 };
    b.amount += amount;
    b.papers += 1;
    // If one borrower's papers carry different grades, show the weakest.
    if (GRADE_ORDER.indexOf(grade) > GRADE_ORDER.indexOf(b.grade)) b.grade = grade;
    byName.set(name, b);
    grades.set(grade, (grades.get(grade) ?? 0) + amount);
    total += amount;
    used.add(f.name);
  }
  return {
    total,
    grades: GRADE_ORDER.filter((g) => (grades.get(g) ?? 0) > 0).map((g) => ({ grade: g, amount: grades.get(g)! })),
    borrowers: [...byName.values()].sort((a, b) => b.amount - a.amount),
    funds: [...used],
  };
}
