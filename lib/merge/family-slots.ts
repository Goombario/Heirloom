/**
 * Partner slots in a family merge (#489, ADR 0064). Pure, so the server and the
 * merge dialog line the two families up the same way.
 *
 * Two families can merge when they share at least one partner and neither has a
 * partner the other lacks in a filled place: the same two people, or one family
 * with a partner missing. The kept family keeps its slot order; a partner only
 * the other family has fills the kept family's empty slot. A child link stores a
 * relationship per slot, so the other family's links are read through the map.
 */

export type Slot = 'partner1' | 'partner2';
export interface Partners { partner1: number | null; partner2: number | null }

const present = (p: Partners) => [p.partner1, p.partner2].filter((v): v is number => v != null);

/** Whether the two partner sets can be one family: one holds the other, and they share someone. */
export function partnersCompatible(a: Partners, b: Partners): boolean {
    const pa = new Set(present(a));
    const pb = new Set(present(b));
    if (pa.size === 0 || pb.size === 0) return false;
    const shared = [...pa].filter((id) => pb.has(id));
    if (shared.length === 0) return false;
    return [...pa].every((id) => pb.has(id)) || [...pb].every((id) => pa.has(id));
}

/** The same two people in both families. */
export function partnersExact(a: Partners, b: Partners): boolean {
    const pa = present(a);
    const pb = present(b);
    return pa.length === 2 && pb.length === 2 && pa.every((id) => pb.includes(id));
}

export interface SlotPlan {
    /** The kept family's partners after the merge. */
    result: Partners;
    /** The kept slot that the other family's partner gets, if one fills an empty place. */
    fill: { slot: Slot; personId: number; from: Slot } | null;
    /** For each slot of the other family, the kept slot it lines up with. */
    map: Record<Slot, Slot>;
}

/** How the other family's slots line up with the kept family's. Assumes {@link partnersCompatible}. */
export function planSlots(kept: Partners, other: Partners): SlotPlan {
    const result: Partners = { ...kept };
    let fill: SlotPlan['fill'] = null;
    for (const from of ['partner1', 'partner2'] as const) {
        const id = other[from];
        if (id == null || id === kept.partner1 || id === kept.partner2) continue;
        const slot: Slot = kept.partner1 == null ? 'partner1' : 'partner2';
        result[slot] = id;
        fill = { slot, personId: id, from };
    }
    const map = {} as Record<Slot, Slot>;
    const used = new Set<Slot>();
    for (const from of ['partner1', 'partner2'] as const) {
        const id = other[from];
        if (id == null) continue;
        const slot: Slot = result.partner1 === id ? 'partner1' : 'partner2';
        map[from] = slot;
        used.add(slot);
    }
    for (const from of ['partner1', 'partner2'] as const) {
        if (map[from]) continue;
        const slot: Slot = !used.has(from) ? from : (from === 'partner1' ? 'partner2' : 'partner1');
        map[from] = slot;
        used.add(slot);
    }
    return { result, fill, map };
}

/** A child link of the other family, as relationships to the kept family's slots. */
export function mapRelationships<T>(link: Record<Slot, T>, map: Record<Slot, Slot>): Record<Slot, T> {
    const out = {} as Record<Slot, T>;
    out[map.partner1] = link.partner1;
    out[map.partner2] = link.partner2;
    return out;
}

/** True when the plan puts the other family's slots the other way round. */
export const slotsSwapped = (map: Record<Slot, Slot>) => map.partner1 !== 'partner1';
