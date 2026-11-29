import type { DataClient } from '@/lib/data/types';
import { markGone, readTrail, writeTrail, type TrailType } from './sessionTrail';

const SUB_CLIENTS: Record<string, TrailType> = { people: 'person', families: 'family', places: 'place', cases: 'case' };

/**
 * A deleted record's step on the session trail stays as plain text, not a dead
 * link (#26). Every delete of a person, family, place or case goes through the
 * data client's `remove`, so the trail hears of it here, whichever page did it.
 */
export function withTrailDeletes(client: DataClient): DataClient {
  return new Proxy(client, {
    get(target, prop, receiver) {
      const sub = Reflect.get(target, prop, receiver);
      const type = typeof prop === 'string' ? SUB_CLIENTS[prop] : undefined;
      if (!type || !sub || typeof sub !== 'object') return sub;
      return new Proxy(sub as object, {
        get(s, p, r) {
          const value = Reflect.get(s, p, r);
          if (p !== 'remove' || typeof value !== 'function') return value;
          return async (id: number, ...rest: unknown[]) => {
            const result = await (value as (...a: unknown[]) => Promise<unknown>).apply(s, [id, ...rest]);
            writeTrail(markGone(readTrail(), type, String(id)));
            return result;
          };
        },
      });
    },
  }) as DataClient;
}
