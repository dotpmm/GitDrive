import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  agentRules: false,
  async redirects() {
    return [
      {
        source: "/drive",
        destination: "/home",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
