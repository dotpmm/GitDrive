import type { Metadata } from "next";

import { SharedLinkPage } from "@/components/gitdrive";
import { pageMetadata } from "@/lib/page-metadata";

export const metadata: Metadata = pageMetadata(
  "Shared item",
  "View a file or folder shared with a GitDrive link.",
);

export default async function SharedItemPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <SharedLinkPage token={token} />;
}
