'use client';

import { useTranslations } from 'next-intl';
import { getDataClient } from '@/lib/data';
import { PersonFinder } from '@/app/components/ui';
import type { PickedPerson } from '@/app/components/PersonPickerSheet';
import type { GapTarget } from '@/app/components/tree/types';
import { gapParentPlan } from '@/app/people/view/mobile/familyLinks';
import { runLinkPlan } from '@/app/people/view/mobile/runLinkPlan';
import { useChange } from '@/app/people/view/mobile/useChange';

/** The slot that was clicked, and where it sat on screen when it was. */
export interface GapPick {
  gap: GapTarget;
  /** A pedigree slot's card, or a fan chart segment (#376). */
  anchor: HTMLElement | SVGElement;
}

/**
 * Add a parent from an empty pedigree slot (#305). The person finder the Add
 * family rail uses (search, or Create "…" as a new person) opens at the slot, in
 * a fixed layer over the canvas so it reads at full size whatever the zoom. The
 * slot says which parent, so the links are made without asking: the child's
 * half-known parent family takes them, else a new family (`gapParentPlan`). The
 * tree reloads and a toast offers Undo.
 */
export function GapParentFinder({ pick, treeId, canUndo, onChanged, onClose }: {
  pick: GapPick;
  treeId: number | null;
  canUndo: boolean;
  onChanged: () => Promise<void> | void;
  onClose: () => void;
}) {
  const t = useTranslations('treeView');
  const tf = useTranslations('mobileFamily');
  const run = useChange({ treeId, canUndo, onChanged });
  const { gap, anchor } = pick;
  const rect = anchor.getBoundingClientRect();
  const childName = gap.childName || t('this_person');
  // Neutral: the slot's side only places the parent; it never sets their sex.
  const title = t('add_parent_for', { name: childName });

  const add = (picked: PickedPerson, name: string, sex: string | null) => {
    void run(async () => {
      const client = await getDataClient();
      const child = await client.people.get(gap.childId, treeId);
      return runLinkPlan({ client, plan: gapParentPlan(child, gap.slot), picked, treeId, canUndo });
    }, { message: tf('added_parent', { name, of: childName, sex: sex ?? 'other', married: 'no' }) });
  };

  const close = () => {
    onClose();
    if (anchor.isConnected) anchor.focus();
  };

  return (
    <div className="fixed z-40" style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}>
      <PersonFinder
        defaultOpen
        onClose={close}
        title={title}
        treeId={treeId}
        excludeIds={[gap.childId]}
        onPick={(p) => add({ kind: 'existing', person: p }, [p.FirstName, p.LastName].filter(Boolean).join(' '), p.Sex ?? null)}
        onCreate={(typed) => {
          const words = typed.trim().split(/\s+/).filter(Boolean);
          const lastName = words.slice(1).join(' ');
          add({ kind: 'new', draft: { firstName: words[0] ?? '', lastName, sex: null, birthDate: null } }, [words[0], lastName].filter(Boolean).join(' '), null);
        }}
        trigger={(props) => (
          // The finder's own trigger, laid over the slot; the slot's button is the
          // way in, so this one stays out of the tab order.
          <button type="button" {...props} tabIndex={-1} aria-label={title} className="block w-full h-full opacity-0 cursor-pointer" />
        )}
      />
    </div>
  );
}
