// Which companies have a building in the window. The city is made up: a tower is a bookmark, and
// says nothing about where a company is, how big it is or how it is doing.

export type CompanyRef = { isin: string; name: string; industry: string | null };

/** The buildings a page leaves in view, left to right (measured in visual/anchors.ts). */
export const TOWERS = ["b2", "b7", "b3", "b4", "b5", "b8", "b6"] as const;

/**
 * The guest's largest companies, one tower each. Ordered by industry, then by an id that never
 * changes, so neighbours belong together and height never follows the money. The same holdings
 * always give the same skyline.
 */
export function towersFor<T extends CompanyRef>(largestFirst: T[]): { tower: string; company: T }[] {
  return largestFirst
    .slice(0, TOWERS.length)
    .sort((a, b) => (a.industry ?? "").localeCompare(b.industry ?? "") || (a.isin < b.isin ? -1 : 1))
    .map((company, i) => ({ tower: TOWERS[i], company }));
}
