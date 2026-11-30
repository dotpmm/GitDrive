import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

import { THEME_INIT_SCRIPT } from "@/components/theme-init";
import "../styles.css";

export const metadata: Metadata = {
  title: "GitDrive",
  description: "Private file storage on GitHub",
  applicationName: "GitDrive",
  authors: [{ name: "Thanas-R", url: "https://github.com/Thanas-R" }],
  creator: "Thanas-R",
  publisher: "Thanas-R",
  keywords: ["GitDrive", "file storage", "GitHub", "private files", "sharing"],
  manifest: "/site.webmanifest",
  icons: {
    icon: [
      { url: "/favicon-96x96.png", type: "image/png", sizes: "96x96" },
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/favicon.ico", sizes: "any" },
    ],
    shortcut: ["/favicon.ico"],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180" }],
  },
  appleWebApp: {
    title: "GitDrive",
  },
  openGraph: {
    type: "website",
    title: "GitDrive",
    description: "Private file storage on GitHub",
  },
  twitter: {
    card: "summary_large_image",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="dark" data-palette="graphite" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Google+Sans+Flex:opsz,slnt,wdth,wght,GRAD,ROND@6..144,-10..0,25..151,1..1000,0..100,0..100&display=swap"
        />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Rounded:opsz,wght,FILL,GRAD@20..48,300..700,0..1,-50..200&display=block"
        />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
