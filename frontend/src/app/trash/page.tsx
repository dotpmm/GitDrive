import { WorkspacePage } from "@/components/gitdrive";
import { pageMetadata } from "@/lib/page-metadata";

export const metadata = pageMetadata("Trash", "Review deleted files in GitDrive.");

export default function TrashPage() {
  return <WorkspacePage mode="trash" />;
}
