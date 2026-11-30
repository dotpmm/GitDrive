import { WorkspacePage } from "@/components/gitdrive";
import { pageMetadata } from "@/lib/page-metadata";

export const metadata = pageMetadata("Starred", "Your starred GitDrive files in one place.");

export default function StarredPage() {
  return <WorkspacePage mode="starred" />;
}
