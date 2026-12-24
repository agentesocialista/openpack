import type { NextConfig } from "next";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";

const nextConfig: NextConfig = {
    basePath,
    output: "export",
    outputFileTracingRoot: process.cwd(),
    experimental: {
        agentUpgrade: "security",
    },
    images: {
        unoptimized: true,
        localPatterns: [{ pathname: "/**" }],
    },
};

export default nextConfig;
