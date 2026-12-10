'use client';

import { useMemo, useState } from 'react';
import { addRoleOnLoad, clearAddParam } from '../addRoleParam';
import { useTranslations } from 'next-intl';
import type { PersonGalleryMedia, PersonWithRelations } from '@/lib/db/schema';
import type { AuditedChange } from '@/lib/data/types';
import { getDataClient } from '@/lib/data';
import { formatYearOrEmpty } from '@/lib/date-utils';
import { livingStatus } from '@/lib/living';
import { displayFullName } from '@/lib/utils/names';
import { getInitials } from '@/lib/utils/initials';
import { useErrorToast } from '@/app/components/useErrorToast';
import { useUndoRemoval } from '@/app/hooks/useUndoRemoval';
import { useReturnFocus } from '@/app/hooks/useReturnFocus';
import { useKeepInView } from '@/app/hooks/useKeepInView';
import { kindKey } from '@/app/families/view/mobile/model';
import { ArrowUpRight } from '@/lib/icons';
import JourneySketch, { type SketchStop } from '@/app/components/JourneySketch';
import { AddRow, DetailRail, FamilyRecordRow, Lifespan, OpenInTreeRow, PersonRow, SectionHeader } from '@/app/components/ui';
import { AddFamilyPanel } from './AddFamilyPanel';
import { prefetchPerson } from '../personCache';
import type { RunChange } from '../mobile/useChange';
import { nameBarParts, type FamilyCard, type PortraitPerson } from '../mobile/model';
import { desktopFamily, type ChildEntry, type ParentBlock, type PartnerBlock, type SiblingEntry } from './family';
import { prefetchFamily } from '@/app/families/view/familyCache';

/**
 * The desktop person page's right rail (#49): Open in tree, then a block per parent
 * family (its record row, the parents, this person's siblings through it), a block
 * per partnership (its record row, the partner, their children), Add family and the
 * journey. Unlinks act at once and offer Undo (editors only).
 */
export function FamilyRail({ person, portrait, treeId, canEdit, canDelete, journey, onShowJourney, onChanged, run }: {
  person: PersonWithRelations;
  portrait?: PersonGalleryMedia;
  treeId: number | null;
  /** Add family: every rung but viewer. */
  canEdit: boolean;
  /** Unlinks: editors only (the services refuse contributors, #848). */
  canDelete: boolean;
  /** The journey map's geocoded stops, oldest first; the section shows only when there is one. */
  journey: SketchStop[];
  onShowJourney: () => void;
  onChanged: () => void;
  /** Add family's writes: reload, then the Undo toast. */
  run: RunChange;
}) {
  const t = useTranslations('personDesktop');
  const family = useMemo(() => desktopFamily(person, portrait), [person, portrait]);
  const given = nameBarParts(person).given || t('this_person');
  const { reportError } = useErrorToast();
  const offerUndo = useUndoRemoval(treeId);
  // The tree's person menu opens the page with Add a relative at a role (#257).
  const [startRole] = useState(addRoleOnLoad);
  const [adding, setAddingState] = useState(() => canEdit && startRole != null);
  const setAdding = (next: boolean) => { if (!next) clearAddParam(); setAddingState(next); };
  // The button unmounts while the panel is open; closing hands focus back (#690).
  const addRef = useReturnFocus(adding);
  // The panel opens at the rail's foot, often below the fold: scroll it into view as it opens and grows.
  const panelRef = useKeepInView<HTMLDivElement>(adding);

  const unlink = async (write: () => Promise<AuditedChange[]>, message: string) => {
    try {
      const changes = await write();
      onChanged();
      offerUndo(changes, message, onChanged);
    } catch (e) {
      reportError(e);
    }
  };

  const removeAsChild = (familyId: number, child: { Id: number }, childName: string, card: FamilyCard) => unlink(
    async () => {
      const client = await getDataClient();
      return [await client.families.removeChild(familyId, child.Id, treeId)];
    },
    unlinkedMessage(t, childName, card),
  );

  const removePartnerSlot = (b: PartnerBlock) => unlink(
    async () => {
      const client = await getDataClient();
      // Mobile style (#49): only this person's slot empties; the family stays with the
      // other partner and the children. A family that would be left with nobody at all
      // goes, so no empty record lingers in the Families list (Undo brings it back).
      if (!b.partner && b.children.length === 0) return [await client.families.remove(b.familyId, treeId)];
      const slot = person.spouses?.find((s) => s.family.Id === b.familyId)?.family.Partner1Id === person.Id ? 'Partner1Id' : 'Partner2Id';
      const saved = await client.families.update(b.familyId, { [slot]: null }, treeId);
      return saved.auditIds.map((auditId) => ({ auditId }));
    },
    b.partner
      ? t('partner_unlinked', { name: given, other: nameBarParts({ ...b.partner, EffectiveFirstName: b.partner.EffectiveFirstName ?? null, Nickname: b.partner.Nickname ?? null }).given || t('this_person') })
      : t('partner_unlinked_alone', { name: given }),
  );

  const parentSets = family.parentBlocks.length;
  const partners = family.partnerBlocks;
  const withChildren = partners.some((b) => b.children.length > 0);
  // Only real partners earn the word: a family with no partner in it heads as its
  // children, and an editor with no family yet sees just "+ Add family".
  const partnerCount = partners.filter((b) => b.partner).length;
  const childCount = partners.reduce((n, b) => n + b.children.length, 0);
  const partnerHeading = partnerCount > 0
    ? t(withChildren ? 'partners_children_heading' : 'partners_heading', { count: partners.length })
    : withChildren ? t('children', { count: childCount }) : null;

  // "+ Add family" closes the Partners section; with no partner yet there is no
  // such section, so it closes Parents instead, without a bar or heading of its own.
  const addFamily = canEdit ? (
    <div className={partners.length > 0 ? 'rail-addrow' : 'mt-2'}>
      {/* A plain "+ Add family" button, not an expander: the panel takes
          its place while open, as on the locked person page. */}
      {!adding && <div className="ledger-foot ledger-foot--plain"><AddRow ref={addRef} label={t('add_family')} onClick={() => setAdding(true)} /></div>}
      {adding && (
        // Escape closes it; the button comes back with focus (#690).
        <div ref={panelRef} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setAdding(false); } }}>
          <AddFamilyPanel
            person={person}
            startRole={startRole ?? undefined}
            treeId={treeId}
            canUndo={canDelete}
            run={run}
            onClose={() => setAdding(false)}
          />
        </div>
      )}
    </div>
  ) : null;

  return (
    // The locked board's rail: Open in tree, then PARENTS and PARTNER AND CHILDREN as
    // two sections behind hairline bars, each family's people under its record row,
    // siblings and children nested on a guide line.
    <DetailRail look="open" className="rail-bars">
      <OpenInTreeRow personId={person.Id} firstName={given} />

      <section id="parents" aria-labelledby="rail-parents" className="rail-anchor">
        <SectionHeader level="label" as="h3" headingId="rail-parents" title={t('parents')} />
        {parentSets === 0 && <p className="m-0 text-sm text-text-muted">{t('no_parents')}</p>}
        {family.parentBlocks.map((b, i) => (
          <ParentBlockView
            key={b.familyId}
            block={b}
            index={i}
            total={parentSets}
            treeId={treeId}
            unlink={canDelete ? () => removeAsChild(b.familyId, person, given, b.card) : undefined}
            unlinkLabel={t('remove_from_family', { name: given })}
          />
        ))}
        {!partnerHeading && addFamily}
      </section>

      {partnerHeading && (
        <section aria-labelledby="rail-partners">
          <SectionHeader level="label" as="h3" headingId="rail-partners" title={partnerHeading} />
          {partners.map((b, i) => (
            <PartnerBlockView
              key={b.familyId}
              block={b}
              index={i}
              total={partners.length}
              treeId={treeId}
              given={given}
              unlinkSelf={canDelete ? () => removePartnerSlot(b) : undefined}
              unlinkChild={canDelete ? (c) => removeAsChild(b.familyId, c.person, displayFullName(c.person) || t('this_person'), b.card) : undefined}
            />
          ))}
          {addFamily}
        </section>
      )}

      {journey.length > 0 && (
        <section aria-labelledby="rail-journey">
          <SectionHeader level="label" as="h3" headingId="rail-journey" title={t('journey')} />
          {/* The whole block opens the full journey map, as the family rail's Where they lived. */}
          <button type="button" onClick={onShowJourney}
            className="block w-full p-0 text-left bg-transparent border-0 cursor-pointer rounded-card focus-ring">
            <JourneySketch stops={journey} />
            <span className="flex items-center gap-2 mt-2">
              <span className="flex-1 text-sm text-text-secondary">
                {t('journey_places', { count: journey.length })}
                {/* The visible words, then the action, so voice control can say them (WCAG 2.5.3, #21). */}
                <span className="sr-only">, {t('journey_open')}</span>
              </span>
              <ArrowUpRight className="w-3.5 h-3.5 text-link" aria-hidden="true" />
            </span>
          </button>
        </section>
      )}
    </DetailRail>
  );
}

type Translate = ReturnType<typeof useTranslations<'personDesktop'>>;

/** "Anna is no longer a child of Johan and Kristina." Names come in whole, never joined. */
function unlinkedMessage(t: Translate, name: string, card: FamilyCard): string {
  const [first, second] = card.names;
  if (first && second) return t('unlinked_two', { name, first, second });
  if (first) return t('unlinked_one', { name, first });
  return t('unlinked_family', { name });
}

function useFamilyRowText() {
  const t = useTranslations('personDesktop');
  const tk = useTranslations('familyPhone');
  return (card: FamilyCard) => {
    const [a, b] = card.names;
    const title = b ? t('family_of_two', { first: a, second: b }) : a ? t('family_of_one', { name: a }) : t('family_unnamed');
    const sub = [
      tk(`kind_${kindKey(card.type)}`),
      formatYearOrEmpty(card.startDate),
      card.childCount > 0 ? t('children_count', { count: card.childCount }) : '',
    ].filter(Boolean).join(' · ');
    return { title, sub };
  };
}

function Row({ person, treeId, role, unlink }: { person: PortraitPerson; treeId: number | null; role?: string | null; unlink?: { label: string; onClick: () => void } }) {
  const t = useTranslations('personDesktop');
  return (
    <PersonRow
      href={`/people/view?id=${person.Id}`}
      name={displayFullName(person) || t('unknown')}
      initials={getInitials(person.FirstName, person.LastName)}
      sex={person.Sex}
      mediaId={person.PrimaryMediaId ?? null}
      focalX={person.FocalX}
      focalY={person.FocalY}
      focalRadius={person.FocalRadius}
      treeId={treeId}
      nameStyle="serif"
      lifespan={person.BirthDate || person.DeathDate ? <Lifespan birth={person.BirthDate} death={person.DeathDate} status={livingStatus(person)} /> : null}
      role={role}
      unlink={unlink}
      onIntent={() => prefetchPerson(person.Id, treeId)}
    />
  );
}


/** With more than one set: "Adoptive parents · 2 of 2" over the set. */
function SetHead({ title, index, total }: { title: string; index: number; total: number }) {
  const t = useTranslations('personDesktop');
  if (total < 2) return null;
  return (
    <p className="rail-subhead">
      <b>{title}</b>
      <span>{t('n_of_total', { n: index + 1, m: total })}</span>
    </p>
  );
}

function ParentBlockView({ block, index, total, treeId, unlink, unlinkLabel }: {
  block: ParentBlock; index: number; total: number; treeId: number | null;
  unlink?: () => void; unlinkLabel: string;
}) {
  const t = useTranslations('personDesktop');
  const rowText = useFamilyRowText();
  const { title, sub } = rowText(block.card);
  const heading = block.headingLink ? t(`parents_${block.headingLink}`) : t('parents');
  const sibRole = (s: SiblingEntry) => (s.kind === 'half' ? t('half_sibling') : s.kind === 'step' ? t('step_sibling') : null);
  return (
    <div className="rail-block">
      <SetHead title={heading} index={index} total={total} />
      <FamilyRecordRow
        density="desktop"
        arrow={false}
        href={`/families/view?id=${block.familyId}`}
        onIntent={() => prefetchFamily(block.familyId, treeId)}
        title={title}
        sub={sub}
        stack={block.card.stack}
        treeId={treeId}
        unlink={unlink ? { label: unlinkLabel, onClick: unlink } : undefined}
      />
      {block.parents.length === 0 && <p className="m-0 px-1 text-sm text-text-muted">{t('parents_unknown')}</p>}
      {/* A parent's role shows only when the link isn't by birth ("Stepfather"). */}
      {block.parents.map((p) => (
        <Row key={p.person.Id} person={p.person} treeId={treeId} role={p.link ? t(`role_${p.role}_${p.link}`) : null} />
      ))}
      {block.siblings.length > 0 && (
        <div className="rail-kids">
          <span className="rail-kids__label">{t('siblings', { count: block.siblings.length })}</span>
          {block.siblings.map((s) => <Row key={s.person.Id} person={s.person} treeId={treeId} role={sibRole(s)} />)}
        </div>
      )}
    </div>
  );
}

function PartnerBlockView({ block, index, total, treeId, given, unlinkSelf, unlinkChild }: {
  block: PartnerBlock; index: number; total: number; treeId: number | null; given: string;
  unlinkSelf?: () => void; unlinkChild?: (c: ChildEntry) => void;
}) {
  const t = useTranslations('personDesktop');
  const rowText = useFamilyRowText();
  const { title, sub } = rowText(block.card);
  const childRole = (c: ChildEntry) => {
    if (!c.role) return null;
    if (c.role === 'step') return t(c.person.Sex === 'M' ? 'stepson' : c.person.Sex === 'F' ? 'stepdaughter' : 'stepchild');
    return t(`child_${c.role}`);
  };
  // "m. 1919" on a marriage with a year; otherwise the partner's word.
  const married = block.type === 'Marriage' || block.type == null;
  const year = formatYearOrEmpty(block.startDate);
  const partnerRole = married && year ? t('married_year', { year }) : married ? null : t('role_partner');
  return (
    <div className="rail-block">
      <SetHead title={t('partner')} index={index} total={total} />
      <FamilyRecordRow
        density="desktop"
        arrow={false}
        href={`/families/view?id=${block.familyId}`}
        onIntent={() => prefetchFamily(block.familyId, treeId)}
        title={title}
        sub={sub}
        stack={block.card.stack}
        treeId={treeId}
        unlink={unlinkSelf ? { label: t('remove_as_partner', { name: given }), onClick: unlinkSelf } : undefined}
      />
      {block.partner
        ? <Row person={block.partner} treeId={treeId} role={partnerRole} />
        : <p className="m-0 px-1 text-sm text-text-muted">{t('partner_unknown')}</p>}
      {block.children.length > 0 && (
        <div className="rail-kids">
          <span className="sr-only">{t('children', { count: block.children.length })}</span>
          {block.children.map((c) => (
            <Row
              key={c.person.Id}
              person={c.person}
              treeId={treeId}
              role={childRole(c)}
              unlink={unlinkChild ? { label: t('remove_child', { name: displayFullName(c.person) || t('unknown') }), onClick: () => unlinkChild(c) } : undefined}
            />
          ))}
        </div>
      )}
    </div>
  );
}
