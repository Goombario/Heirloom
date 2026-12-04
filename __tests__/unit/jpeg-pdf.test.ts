import { describe, it, expect } from 'vitest';
import { dataUrlBytes, defaultPaper, jpegPdf, pagePoints } from '@/lib/print/jpeg-pdf';

const text = (b: Uint8Array) => new TextDecoder('latin1').decode(b);
const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);

describe('jpegPdf', () => {
  it('writes one page per picture, at the paper size, with a correct xref', () => {
    const pdf = text(jpegPdf([{ jpeg: fakeJpeg, width: 20, height: 10 }, { jpeg: fakeJpeg, width: 20, height: 10 }], [792, 612]));
    expect(pdf.startsWith('%PDF-1.4')).toBe(true);
    expect(pdf).toContain('/Count 2 /Kids [3 0 R 6 0 R]');
    expect(pdf.match(/\/MediaBox \[0 0 792 612\]/g)).toHaveLength(2);
    expect(pdf).toContain('/Filter /DCTDecode /Length 9');
    // Each xref entry points at its object.
    const xref = Number(pdf.match(/startxref\n(\d+)/)![1]);
    expect(pdf.slice(xref, xref + 4)).toBe('xref');
    const entries = pdf.slice(xref).split('\n').slice(3, 11);
    entries.forEach((e, i) => expect(pdf.slice(Number(e.slice(0, 10)), Number(e.slice(0, 10)) + 8)).toBe(`${i + 1} 0 obj`.padEnd(8, '\n').slice(0, 8)));
  });

  it('refuses an empty document', () => {
    expect(() => jpegPdf([], [612, 792])).toThrow();
  });
});

describe('paper', () => {
  it('defaults to Letter in English and A4 otherwise, and turns for landscape', () => {
    expect(defaultPaper('en')).toBe('letter');
    expect(defaultPaper('fr')).toBe('a4');
    expect(defaultPaper('ru')).toBe('a4');
    expect(pagePoints('letter', true)).toEqual([792, 612]);
    expect(pagePoints('legal', false)).toEqual([612, 1008]);
  });

  it('reads a data URL', () => {
    expect([...dataUrlBytes('data:image/jpeg;base64,/9j/')]).toEqual([0xff, 0xd8, 0xff]);
  });
});
