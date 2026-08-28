import { readFile } from "node:fs/promises";
import path from "node:path";

export const runtime = "nodejs";
export const dynamic = "force-static";

// The one real Earth asset lives at the repo-root `model/earth.glb`
// (outside `public/`, which is reserved for generated/derived assets).
// This route is the only bridge that makes `/model/earth.glb` resolvable
// from the browser without copying/duplicating the file.
const MODEL_PATH = path.join(process.cwd(), "model", "earth.glb");

let filePromise: Promise<Buffer> | null = null;
function loadModelFile(): Promise<Buffer> {
  if (!filePromise) {
    filePromise = readFile(MODEL_PATH);
  }
  return filePromise;
}

export async function GET() {
  const buffer = await loadModelFile();
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "model/gltf-binary",
      "Content-Length": String(buffer.byteLength),
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
