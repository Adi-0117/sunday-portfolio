// The photograph behind each section. All from Unsplash, free under the Unsplash License
// (no permission, fee or credit needed). Photographer and link kept here for our records. Files live in public/art,
// resized to 2000px WebP.

export type Art = {
  src: string;
  alt: string;
  place: string;
  by: string;
  link: string; // the photo's Unsplash page
  focus: string; // CSS object-position: keeps the subject in frame on narrow screens
};

const ART = {
  today: {
    src: "/art/today.webp",
    alt: "Alpine ridges rising out of morning fog at sunrise",
    place: "Piedmont Alps, Italy",
    by: "Konstantin Kleine",
    link: "https://unsplash.com/photos/mountains-with-fog-V1NVvXmO_dk",
    focus: "50% 40%",
  },
  portfolio: {
    src: "/art/portfolio.webp",
    alt: "A snow peak catching the last golden light above dark valleys",
    place: "Siguniangshan, Sichuan",
    by: "Andrew Hua",
    link: "https://unsplash.com/photos/a-view-of-a-mountain-range-at-sunset-jhkIdk9X92M",
    focus: "35% 30%",
  },
  news: {
    src: "/art/news.webp",
    alt: "The sun setting behind the Mumbai skyline, seen across the sea from Marine Drive",
    place: "Marine Drive, Mumbai",
    by: "Sushant Hembrom",
    link: "https://unsplash.com/photos/the-sun-is-setting-over-the-city-skyline-07tEjjVQ_a8",
    focus: "45% 45%",
  },
  companies: {
    src: "/art/harbour-copenhagen.webp",
    alt: "Harbour cranes and the opera house silhouetted against a burning orange sunset",
    place: "Copenhagen harbour",
    by: "heino eisner",
    link: "https://unsplash.com/photos/industrial-cranes-silhouetted-against-a-vibrant-sunset-sky-799L1jVVvAc",
    focus: "70% 45%",
  },
  story: {
    src: "/art/story.webp",
    alt: "An empty desert highway running into a glowing sunset",
    place: "Death Valley, California",
    by: "Gilberto Parada",
    link: "https://unsplash.com/photos/empty-road-during-golden-hour-2_0yendZrko",
    focus: "50% 50%",
  },
  ask: {
    src: "/art/ask.webp",
    alt: "The Milky Way over a mountain ridge, a last band of sunset on the horizon",
    place: "Gantrisch, Switzerland",
    by: "Oleg Demakov",
    link: "https://unsplash.com/photos/a-starry-night-sky-over-mountains-kkAEFbbA0DY",
    focus: "50% 35%",
  },
  "what-if": {
    src: "/art/what-if.webp",
    alt: "The Bandra–Worli Sea Link curving over the sea at sunset",
    place: "Bandra–Worli Sea Link, Mumbai",
    by: "Ishaan Sen",
    link: "https://unsplash.com/photos/a-long-suspension-bridge-over-the-ocean-at-sunset-PkWaGNTWbcE",
    focus: "40% 50%",
  },
  learn: {
    src: "/art/learn.webp",
    alt: "A forested valley and a still lake under a peach sunset",
    place: "Black Mountain, Canada",
    by: "Luc Tribolet",
    link: "https://unsplash.com/photos/photo-of-mountain-body-of-water-and-forest-during-sunset-PmS9IRiL7Es",
    focus: "50% 45%",
  },
  quiz: {
    src: "/art/quiz.webp",
    alt: "The Milky Way arching over a rocky mountain path at night",
    place: "Madeira, Portugal",
    by: "Sebastian Knoll",
    link: "https://unsplash.com/photos/milky-way-arching-over-a-rocky-mountain-path-IPCh5x1whiQ",
    focus: "50% 40%",
  },
  login: {
    src: "/art/login.webp",
    alt: "Snow peaks above a sea of clouds at dusk",
    place: "Weisshorn, Switzerland",
    by: "Sam Ferrara",
    link: "https://unsplash.com/photos/aerial-photo-of-foggy-mountains-1527pjeb6jg",
    focus: "35% 50%",
  },
} satisfies Record<string, Art>;

export type ArtKey = keyof typeof ART;

/** Which photograph a path gets. Company pages share the Companies one. */
export function artFor(path: string | null): Art {
  const seg = (path ?? "").split("/")[1] ?? "";
  if (seg === "company") return ART.companies;
  if (seg in ART) return ART[seg as ArtKey];
  return ART.portfolio;
}
