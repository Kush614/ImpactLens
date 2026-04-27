import { withAvatarkit } from "@spatialwalk/avatarkit/next";

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  experimental: {
    serverActions: { bodySizeLimit: "10mb" },
  },
  serverExternalPackages: [
    "edge-tts-universal",
    "ws",
    "bufferutil",
    "utf-8-validate",
  ],
};

export default withAvatarkit(nextConfig);
