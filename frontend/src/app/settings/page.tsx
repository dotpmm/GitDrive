import { SettingsPage } from "@/components/gitdrive";
import { pageMetadata } from "@/lib/page-metadata";

export const metadata = pageMetadata(
  "Settings",
  "Manage your GitDrive profile, privacy, and appearance preferences.",
);

export default function SettingsRoute() {
  return <SettingsPage />;
}
