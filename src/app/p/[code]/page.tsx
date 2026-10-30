import type { Metadata } from "next";
import { PartnerView } from "@/components/partner-view";

// The link holds the room's key, so it is not passed on to other sites, kept in search results or cached.
export const metadata: Metadata = {
  title: "Live conversation – OnBeat",
  description: "Captions and replies from a conversation shared with you.",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

/** The other person's page, opened from the QR code: /p/<room code>?k=<the room's key>. Public; the key is its credential. */
export default async function PartnerPage({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ k?: string | string[] }> }) {
  const [{ code }, { k }] = await Promise.all([params, searchParams]);
  return <PartnerView code={code.toUpperCase()} partnerKey={typeof k === "string" ? k : ""} />;
}
