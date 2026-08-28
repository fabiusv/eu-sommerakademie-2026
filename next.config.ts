import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The route handler at src/app/model/earth.glb/route.ts reads
  // model/earth.glb via a runtime fs path that the default file tracer
  // can't statically discover - list it explicitly so production/
  // serverless builds still ship the asset.
  outputFileTracingIncludes: {
    "/model/earth.glb": ["./model/earth.glb"],
  },
};

export default nextConfig;
