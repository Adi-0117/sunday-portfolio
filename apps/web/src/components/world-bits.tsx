import type { WorldPhoto } from "@/db/schema";
import type { WorldStory } from "@/lib/world-data";

import { Globe } from "./globe";
import { StoryPhoto } from "./story-photo";

// One dot colour per category; the label itself stays in text colours.
const CATEGORY_DOT: Record<string, string> = {
  India: "#f4b860",
  World: "#9db4ff",
  Economy: "#7fd1a8",
  "Science & tech": "#c3a6ff",
  Climate: "#6cc6d9",
  Health: "#ff9b8a",
  Sport: "#e6d36c",
};

export function CategoryDot({ category }: { category: string }) {
  return <span aria-hidden className="size-1.5 shrink-0 rounded-full" style={{ background: CATEGORY_DOT[category] ?? "#a8a0b3" }} />;
}

export function CategoryChip({ category, region, className = "" }: { category: string; region?: string; className?: string }) {
  const showRegion = region && region !== category && region !== "Global";
  return (
    <span
      className={`category-chip inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-black/60 px-2.5 py-1 text-[0.7rem] font-medium tracking-wide text-[var(--text-primary)] backdrop-blur-md ${className}`}
    >
      <CategoryDot category={category} />
      {category}
      {showRegion && <span className="text-[var(--text-secondary)]">· {region}</span>}
    </span>
  );
}

/** The story's photo, or (no free photo) a globe turned to where it happened. */
export function StoryVisual({
  story,
  sizes,
  globeSize = 220,
  preload = false,
}: {
  story: Pick<WorldStory, "id" | "photo" | "places">;
  sizes: string;
  globeSize?: number;
  preload?: boolean;
}) {
  const globe = (
    <div className="story-globe absolute inset-0 grid place-items-center bg-[radial-gradient(60%_60%_at_50%_45%,rgb(110_80_200/0.25),transparent_70%)]">
      <Globe places={story.places} size={globeSize} labels={false} id={`g${story.id}`} className="h-[82%] w-auto drop-shadow-[0_20px_40px_rgb(0_0_0/0.6)]" />
    </div>
  );
  if (story.photo) {
    return (
      <StoryPhoto
        fallback={globe}
        src={story.photo.src}
        fill
        unoptimized // served by Wikimedia, which allows direct linking
        sizes={sizes}
        preload={preload}
        className="story-photo object-cover"
      />
    );
  }
  return globe;
}

/** What the photo's licence asks for: author, licence, a link to the file. */
export function PhotoCredit({ photo, className = "" }: { photo: WorldPhoto; className?: string }) {
  return (
    <p className={`text-[0.68rem] text-[var(--text-secondary)] ${className}`}>
      Photo:{" "}
      <a href={photo.link} target="_blank" rel="noreferrer" className="hover:text-[var(--text-primary)] hover:underline">
        {photo.author}, {photo.licence}
      </a>
      , via Wikimedia Commons
    </p>
  );
}
