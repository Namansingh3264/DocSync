import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ['postgres','happy-dom','@tiptap/html','mammoth'], devIndicators:false,
};

export default nextConfig;
