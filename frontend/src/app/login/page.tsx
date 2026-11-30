import { LoginPage } from "@/components/gitdrive";
import { pageMetadata } from "@/lib/page-metadata";

export const metadata = pageMetadata("Sign in", "Sign in to your private GitDrive workspace.");

export default function LoginRoute() {
  return <LoginPage />;
}
