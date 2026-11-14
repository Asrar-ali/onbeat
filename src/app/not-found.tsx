import type { Metadata } from "next";
import Link from "next/link";
import { P, SitePage } from "@/components/site-page";
import { primaryButton } from "@/components/ui";

export const metadata: Metadata = {
  title: "Page not found – OnBeat",
};

/** A mistyped or old address: say so plainly and give one big way back. */
export default function NotFound() {
  return (
    <SitePage title="We can't find that page" plain>
      <P>The address may be wrong, or the page may have moved. Your notes and settings are safe.</P>
      <Link href="/" className={`${primaryButton} inline-flex items-center justify-center no-underline max-sm:w-full sm:self-start`}>
        Back to OnBeat
      </Link>
    </SitePage>
  );
}
