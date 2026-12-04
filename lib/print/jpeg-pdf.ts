/**
 * A PDF of whole-page JPEG pictures (#410 X1): one picture per page, drawn edge to
 * edge. The pages are made in the browser (html-to-image), so the PDF needs no
 * fonts and no library: each JPEG goes in as it is (DCTDecode).
 */
export interface PdfPage {
  /** The JPEG file's bytes. */
  jpeg: Uint8Array;
  /** The picture's size in pixels. */
  width: number;
  height: number;
}

export type PaperSize = 'letter' | 'a4' | 'legal';
export const PAPER_SIZES = ['letter', 'a4', 'legal'] as const satisfies readonly PaperSize[];

/** Portrait width and height in points (1/72 inch). */
const PAPER_POINTS: Record<PaperSize, [number, number]> = {
  letter: [612, 792],
  a4: [595.28, 841.89],
  legal: [612, 1008],
};

/** Letter for English, A4 for the languages read where A4 is the paper (#410 X1). */
export const defaultPaper = (language: string): PaperSize => (language.startsWith('en') ? 'letter' : 'a4');

/** The page's width and height in points, turned for landscape. */
export function pagePoints(paper: PaperSize, landscape: boolean): [number, number] {
  const [w, h] = PAPER_POINTS[paper];
  return landscape ? [h, w] : [w, h];
}

const ascii = (s: string) => new TextEncoder().encode(s);
const num = (v: number) => (Math.round(v * 100) / 100).toString();

/** Build the PDF: every page `size` points, each holding its picture stretched to fill it. */
export function jpegPdf(pages: readonly PdfPage[], size: [number, number]): Uint8Array {
  if (pages.length === 0) throw new Error('A PDF needs at least one page');
  const [w, h] = size;
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (b: Uint8Array) => { chunks.push(b); length += b.length; };
  const object = (id: number, body: (Uint8Array | string)[]) => {
    offsets[id] = length;
    push(ascii(`${id} 0 obj\n`));
    for (const part of body) push(typeof part === 'string' ? ascii(part) : part);
    push(ascii('\nendobj\n'));
  };

  // 1 catalog, 2 page tree, then per page: page, picture, contents.
  const pageId = (i: number) => 3 + i * 3;
  push(ascii('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'));
  object(1, ['<< /Type /Catalog /Pages 2 0 R >>']);
  object(2, [`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${pageId(i)} 0 R`).join(' ')}] >>`]);
  pages.forEach((p, i) => {
    const id = pageId(i);
    object(id, [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(w)} ${num(h)}] /Resources << /XObject << /Im0 ${id + 1} 0 R >> >> /Contents ${id + 2} 0 R >>`]);
    object(id + 1, [
      `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`,
      p.jpeg,
      '\nendstream',
    ]);
    const draw = `q ${num(w)} 0 0 ${num(h)} 0 0 cm /Im0 Do Q`;
    object(id + 2, [`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`]);
  });
  const count = 3 + pages.length * 3;
  const xref = length;
  let table = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let id = 1; id < count; id++) table += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  push(ascii(`${table}trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`));

  const out = new Uint8Array(length);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

/** A data URL's bytes (the JPEGs html-to-image makes). */
export function dataUrlBytes(url: string): Uint8Array {
  const b64 = url.slice(url.indexOf(',') + 1);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
