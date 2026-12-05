import { WorkspacePage } from "@/components/gitdrive";
import { pageMetadata } from "@/lib/page-metadata";

export const metadata = pageMetadata("Recent", "Return to your recently updated GitDrive files.");

export default function RecentPage() {
  return <WorkspacePage mode="recent" />;
}
