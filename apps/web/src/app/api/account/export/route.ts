import { exportData } from "@/lib/account";
import { currentSlug } from "@/lib/auth";

// "Download my data": everything Sunday keeps about the signed-in person, as one JSON file.
// The slug comes from the session; nobody can ask for someone else's.

export async function GET() {
  const slug = await currentSlug();
  const data = await exportData(slug);
  const day = data.exportedAt.slice(0, 10);
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="sunday-my-data-${day}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
