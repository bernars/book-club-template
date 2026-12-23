import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Setup checks reads these to give an admin a missing database update to copy.
  outputFileTracingIncludes: {
    "/api/admin/setup-checks": ["./supabase/migrations/*.sql"],
  },
};

export default nextConfig;
