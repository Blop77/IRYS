// Loads the public policy wordings. The PDFs belong to the insurers, so they are
// downloaded on demand and checked by hash, never committed.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { pdfToText, type PdfDocument } from "../packages/core/src/index.ts";

export interface Source { id: string; split?: "tuning" | "held-out"; title: string; url: string; sha256: string }

const RAW = new URL("../data/raw/", import.meta.url);
export const sources: Source[] = JSON.parse(readFileSync(new URL("sources.json", import.meta.url), "utf8"));

export async function loadText(src: Source): Promise<string> {
  const file = new URL(`${src.id}.pdf`, RAW);
  if (!existsSync(file)) {
    mkdirSync(RAW, { recursive: true });
    const res = await fetch(src.url, { headers: { "user-agent": "Mozilla/5.0" } });
    if (!res.ok) throw new Error(`${src.id}: HTTP ${res.status} from ${src.url}`);
    writeFileSync(file, new Uint8Array(await res.arrayBuffer()));
  }
  const data = readFileSync(file);
  const hash = createHash("sha256").update(data).digest("hex");
  if (hash !== src.sha256) throw new Error(`${src.id}: the file has changed since the benchmark was written (sha256 ${hash})`);
  return pdfToText((await getDocument({ data: new Uint8Array(data), verbosity: 0 }).promise) as unknown as PdfDocument);
}
