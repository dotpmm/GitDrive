import { LandingPage } from "@/components/gitdrive";
import { pageMetadata } from "@/lib/page-metadata";

export const metadata = pageMetadata(
  "Welcome",
  "A free drive for private, public, and shared files. Your files stay encrypted on GitHub",
);

export default function WelcomePage() {
  return <LandingPage />;
}
