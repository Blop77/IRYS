// Shared by the CLI and the browser. The caller passes its own pdf.js build.
interface PdfItem { str?: string; hasEOL?: boolean }
interface PdfPage { getTextContent(): Promise<{ items: unknown[] }> }
export interface PdfDocument { numPages: number; getPage(n: number): Promise<PdfPage> }

/** Plain text in reading order, with a form feed between pages so page numbers survive. */
export async function pdfToText(doc: PdfDocument): Promise<string> {
  const pages: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const { items } = await (await doc.getPage(p)).getTextContent();
    pages.push((items as PdfItem[]).map((i) => (i.str ?? "") + (i.hasEOL ? "\n" : "")).join(""));
  }
  return pages.join("\f");
}
