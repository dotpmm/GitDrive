import { WorkspacePage } from "@/components/gitdrive";
import { pageMetadata } from "@/lib/page-metadata";

export const metadata = pageMetadata("Public", "Manage files shared publicly from GitDrive.");

export default function PublicPage() {
  return <WorkspacePage mode="public" />;
}
