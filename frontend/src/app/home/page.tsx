import { WorkspacePage } from "@/components/gitdrive";
import { pageMetadata } from "@/lib/page-metadata";

export const metadata = pageMetadata(
  "Home",
  "Your GitDrive workspace: folders, files, previews, and shared links",
);

export default function HomePage() {
  return <WorkspacePage mode="drive" />;
}
