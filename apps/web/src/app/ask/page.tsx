import type { Metadata } from "next";

import { AskBox } from "./ask-box";
import { PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Ask · Sunday" };

export default function AskPage() {
  return (
    <main className="mx-auto w-full max-w-3xl px-5 py-10 sm:px-8">
      <PageHeader
        title="Ask anything"
        lede="About the companies you own or your own portfolio. Every answer is cited and checked."
      />
      <AskBox />
    </main>
  );
}
