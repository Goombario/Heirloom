'use client';

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import { getDataClient } from '@/lib/data';
import type { PersonResult, PersonWithRelations } from '@/lib/db/schema';
import { displayFullName } from '@/lib/utils/names';
import { PersonFinder, SegmentedControl, SelectField } from '@/app/components/ui';
import { Sheet } from '@/app/components/ui/Sheet';
import { useIsMobile } from '@/app/hooks/useIsMobile';
import { FAMILY_ROLES, linkedIds, type FamilyRole } from '@/app/people/view/mobile/familyLinks';
import { runLinkPlan } from '@/app/people/view/mobile/runLinkPlan';
import { useChange } from '@/app/people/view/mobile/useChange';
import type { RelativeLink } from '@/app/people/AddPersonDialog';
import { relativeFamilies, relativePlan, type RelativeFamily } from './relativeChoices';

// The forms load on first use, as from the quick-add menu.
const AddPersonDialog = dynamic(() => import('@/app/people/AddPersonDialog').then((m) => m.AddPersonDialog), { ssr: false });
const AddPersonSheet = dynamic(() => import('@/app/people/AddPersonSheet').then((m) => m.AddPersonSheet), { ssr: false });

/** The card whose menu asked, the role picked there, and the card on screen. */
export interface RelativePick {
  personId: number;
  role: FamilyRole;
  anchor: HTMLElement | SVGElement;
}

const nameOf = (p: { FirstName?: string | null; LastName?: string | null } | null | undefined) =>
  displayFullName(p as Parameters<typeof displayFullName>[0]) || '';

/**
 * Add a relative from a card's menu without leaving the tree (#336, option A).
 * The person finder the empty parent slots use (#305) opens at the card, with the
 * role from the menu and, for a child or a sibling of several families, which
 * family (a child's starts on the latest marriage, with "No other parent").
 * Picking someone links them; "Add … as a new person" opens the Add person dialog
 * (the sheet on a phone) with the typed name and the relationship set, and its Save
 * links them. Either way the tree reloads in place and a toast offers Undo.
 * Sex is never set from the role.
 */
export function RelativeFinder({ pick, treeId, canUndo, onChanged, onClose }: {
  pick: RelativePick;
  treeId: number | null;
  canUndo: boolean;
  onChanged: () => Promise<void> | void;
  onClose: () => void;
}) {
  const t = useTranslations('treeView');
  const tm = useTranslations('treePersonMenu');
  const tf = useTranslations('mobileFamily');
  const phone = useIsMobile();
  const run = useChange({ treeId, canUndo, onChanged });
  const [role, setRole] = useState<FamilyRole>(pick.role);
  const [person, setPerson] = useState<PersonWithRelations | null>(null);
  const [familyKey, setFamilyKey] = useState<string | null>(null);
  // The typed name, once "Add … as a new person" is chosen: the form takes over.
  const [creating, setCreating] = useState<string | null>(null);
  // The finder closes itself after Create; that close must not end the add.
  const handingOver = useRef(false);

  useEffect(() => {
    let live = true;
    void getDataClient().then((c) => c.people.get(pick.personId, treeId)).then((p) => { if (live) setPerson(p); }, () => { if (live) onClose(); });
    return () => { live = false; };
  }, [pick.personId, treeId, onClose]);

  const { options, initial } = person ? relativeFamilies(role, person) : { options: [], initial: null };
  const family: RelativeFamily | null = options.find((o) => o.key === familyKey) ?? options.find((o) => o.key === initial) ?? null;
  const personName = person ? nameOf(person) || t('this_person') : '';
  const title = t('add_relative_for', { name: personName });
  const familyLabel = (f: RelativeFamily) => f.kind === 'alone'
    ? t('family_no_other_parent')
    : t('family_with', { names: pairNames(f.others.map(nameOf).filter(Boolean)) });
  const pairNames = (names: string[]) => names.length === 2 ? t('names_pair', { a: names[0], b: names[1] }) : names.join(', ');

  const close = () => {
    if (handingOver.current) return;
    onClose();
    if (pick.anchor.isConnected) (pick.anchor.closest<HTMLElement>('.react-flow__node') ?? pick.anchor).focus();
  };

  /** Links `picked` (someone in the tree, or the person the form just made). */
  const link = (pickedId: number, name: string, sex: string | null, before: number[] = []) => run(async () => {
    const client = await getDataClient();
    // Read again: the family may have changed since the finder opened.
    const fresh = await client.people.get(pick.personId, treeId);
    const fam = family && relativeFamilies(role, fresh).options.find((o) => o.key === family.key) || null;
    try {
      const r = await runLinkPlan({
        client, plan: relativePlan(role, fresh, fam), treeId, canUndo,
        picked: { kind: 'existing', person: { Id: pickedId } as PersonResult },
      });
      return { auditIds: [...before, ...r.auditIds] };
    } catch (e) {
      // Nothing is left half-made: the new person goes too.
      if (canUndo && before.length > 0) { try { await client.audit.revert(before, treeId); } catch { /* reported below */ } }
      throw e;
    }
  }, { message: tf(`added_${role}`, { name, of: personName, sex: sex ?? 'other', married: 'no' }) });

  if (creating != null && person) {
    const words = creating.trim().split(/\s+/).filter(Boolean);
    const others = role === 'child' && family?.kind === 'with' ? family.others.map(nameOf).filter(Boolean) : [];
    const relative: RelativeLink = {
      title: t('add_role_for', { role, name: personName }),
      relation: t('relation_of', { role, names: others.length ? pairNames([personName, ...others]) : personName }),
      initialName: { first: words[0] ?? '', last: words.slice(1).join(' ') },
      onCreated: async (created) => {
        // On a failed link the new person was taken back, so the form stays to try
        // again; a contributor can't take it back, so the form goes rather than make a second.
        if (await link(created.id, created.name, created.sex, created.auditIds) || !canUndo) onClose();
      },
    };
    return phone
      ? <AddPersonSheet open onClose={onClose} treeId={treeId} relative={relative} />
      : <AddPersonDialog open onClose={onClose} treeId={treeId} relative={relative} />;
  }

  const header = (
    <div className="grid gap-2.5 px-3 pt-3 pb-2.5 border-b border-border-light">
      {!phone && <span className="text-sm font-semibold text-text">{title}</span>}
      <SegmentedControl aria-label={t('relative_role')} fullWidth value={role}
        onChange={(v) => { setRole(v as FamilyRole); setFamilyKey(null); }}
        options={FAMILY_ROLES.map((r) => ({ v: r, l: r === 'sibling' ? t('role_sibling_short') : tm(`role_${r}`) }))} />
      {options.length > 1 && family && (
        <label className="flex items-center gap-2">
          <span className="text-meta font-medium text-text-secondary shrink-0">{t('relative_family')}</span>
          <SelectField size="sm" aria-label={t('relative_family')} value={family.key} onChange={setFamilyKey}
            options={options.map((o) => ({ value: o.key, label: familyLabel(o) }))} />
        </label>
      )}
    </div>
  );

  const finder = person && (
    <PersonFinder
      defaultOpen
      inline={phone}
      header={header}
      onClose={phone ? undefined : close}
      title={title}
      treeId={treeId}
      excludeIds={linkedIds(person)}
      onPick={(p) => { void link(p.Id, nameOf(p), p.Sex ?? null); if (phone) onClose(); }}
      onCreate={(typed) => { handingOver.current = true; setCreating(typed); }}
      trigger={(props) => (
        // The finder's own trigger, laid over the card; the menu was the way in,
        // so this one stays out of the tab order.
        <button type="button" {...props} tabIndex={-1} aria-label={title} className={phone ? 'sr-only' : 'block w-full h-full opacity-0 cursor-pointer'} />
      )}
    />
  );

  if (phone) {
    return <Sheet open onClose={onClose} title={title}>{finder}</Sheet>;
  }
  const rect = pick.anchor.getBoundingClientRect();
  return (
    <div className="fixed z-40" style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}>
      {finder}
    </div>
  );
}
