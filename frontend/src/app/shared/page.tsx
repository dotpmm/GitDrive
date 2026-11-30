import { WorkspacePage } from "@/components/gitdrive";
import { pageMetadata } from "@/lib/page-metadata";

export const metadata = pageMetadata("Shared", "See files shared with you on GitDrive.");

export default function SharedPage() {
  return <WorkspacePage mode="shared" />;
}
