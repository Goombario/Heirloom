import { describe, expect, it } from 'vitest';
import { readImportStream } from '@/lib/data/http/gedcom';
import type { GedcomImportProgress } from '@/lib/gedcom/import-steps';

// #314: the hosted client reads the import route's NDJSON reply.
const body = (...chunks: string[]) => new ReadableStream<Uint8Array>({
  start(c) { for (const ch of chunks) c.enqueue(new TextEncoder().encode(ch)); c.close(); },
});

describe('readImportStream', () => {
  it('reports progress lines, even split across chunks, and returns the result', async () => {
    const seen: GedcomImportProgress[] = [];
    const result = await readImportStream(
      body('{"progress":{"step":"reading"}}\n{"progress":{"step":"peo', 'ple","done":3,"total":9}}\n', '{"result":{"peopleCount":9}}\n'),
      (p) => seen.push(p),
    );
    expect(seen).toEqual([{ step: 'reading' }, { step: 'people', done: 3, total: 9 }]);
    expect(result).toEqual({ peopleCount: 9 });
  });

  it('throws an error line the way a plain error reply would', async () => {
    await expect(readImportStream(body('{"progress":{"step":"reading"}}\n{"error":"Invalid GEDCOM file: x","status":400}\n')))
      .rejects.toThrow('Invalid GEDCOM file: x');
  });

  it('throws when the stream ends without a result', async () => {
    await expect(readImportStream(body('{"progress":{"step":"reading"}}\n'))).rejects.toThrow(/without a result/);
  });
});
