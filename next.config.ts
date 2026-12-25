import type { NextConfig } from "next";

const nextConfig: NextConfig = {
    experimental: {
        serverActions: {
            bodySizeLimit: '100mb',
        }
    },
    typescript: {
        ignoreBuildErrors: true,
    },
    images: {
         dangerouslyAllowLocalIP: true,
         remotePatterns: [
            { protocol: 'https', hostname: 'covers.openlibrary.org' },
             { protocol: 'https', hostname: 'fra.cloud.appwrite.io' },
             {
                protocol: "https",
                hostname: "oucpyrfjachvljjqeurf.supabase.co",
                pathname: "/storage/v1/object/public/books/**",
            },
        ]}
};

export default nextConfig;
