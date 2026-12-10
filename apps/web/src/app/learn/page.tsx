import type { Metadata } from "next";

import { LearnBoard } from "./learn-board";
import { PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Learn · Sunday" };

export default function LearnPage() {
  return (
    <main className="mx-auto w-full max-w-3xl px-5 py-10 sm:px-8">
      <PageHeader
        title="Learn"
        lede="Finance words, explained with your own money. Mark the ones you've got; they come back for a quick review just before you'd forget them."
      />
      <LearnBoard />
    </main>
  );
}
