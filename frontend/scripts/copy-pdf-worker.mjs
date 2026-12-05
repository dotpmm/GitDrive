import { copyFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";

const candidates = [
  "node_modules/pdfjs-dist/build/pdf.worker.min.mjs",
  "node_modules/pdfjs-dist/build/pdf.worker.mjs",
];

const source = candidates.find((candidate) => existsSync(candidate));

if (!source) {
  console.warn("pdfjs-dist worker not found; PDF previews will fall back to the main thread.");
  process.exit(0);
}

const target = path.join("public", "pdf.worker.min.mjs");
await mkdir("public", { recursive: true });
await copyFile(source, target);
console.log(`Copied ${source} to ${target}`);
