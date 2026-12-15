import type { useTranslations } from 'next-intl';
import type { FamilyType } from '@/lib/db/schema';

type T = ReturnType<typeof useTranslations<'reports'>>;

/** "M", "F" or a dash: the sex column of the children's table. */
export function sexLetter(sex: string | null | undefined, t: T): string {
  return sex === 'M' ? t('sex_m') : sex === 'F' ? t('sex_f') : '—';
}

/** The word before the couple's date: "Married", or the partnership's kind. */
export function familyKindWord(type: FamilyType | null | undefined, t: T): string {
  switch (type) {
    case 'Civil union': return t('fkind_civil_union');
    case 'Common-law': return t('fkind_common_law');
    case 'Other':
    case 'Unknown': return t('fkind_partners');
    default: return t('fkind_married');
  }
}

const LINKS = { Adoption: 'link_adopted', Foster: 'link_foster', Step: 'link_step', Guardian: 'link_guardian' } as const;

/** A child's link to the couple when it isn't by birth to both: "adopted", "stepchild"… */
export function childLinkWord(p1: string | null | undefined, p2: string | null | undefined, t: T): string | null {
  const links = [p1, p2].filter((x): x is keyof typeof LINKS => x != null && x in LINKS);
  if (links.length === 0) return null;
  // One word for the pair: the one both share, else the first.
  return t(LINKS[links[0]]);
}

/** A parent's or child's link word for the line reports. */
export function lineLinkWord(link: string | null | undefined, t: T): string | null {
  return link && link in LINKS ? t(LINKS[link as keyof typeof LINKS]) : null;
}

const VARIANT_TYPES = { nickname: 'vtype_nickname', maiden: 'vtype_maiden', married: 'vtype_married', anglicized: 'vtype_anglicized', alias: 'vtype_alias', given: 'vtype_given', birth: 'vtype_birth' } as const;

/** A name variant's kind in the reader's language; an unknown kind reads "Other name". */
export function variantTypeWord(type: string | null | undefined, t: T): string {
  const key = (type ?? '').trim().toLowerCase();
  return key in VARIANT_TYPES ? t(VARIANT_TYPES[key as keyof typeof VARIANT_TYPES]) : t('vtype_other');
}

/** "Generation 3", with who they are to the start person: "Grandparents", "Grandchildren". */
export function generationHeading(generation: number, direction: 'up' | 'down', t: T): { title: string; sub: string | null } {
  const steps = generation - 1;
  if (steps === 0) return { title: t('generation', { n: generation }), sub: null };
  const greats = Math.max(0, steps - 2);
  const sub = direction === 'up'
    ? t('relation_up', { steps: String(Math.min(steps, 4)), greats })
    : t('relation_down', { steps: String(Math.min(steps, 4)), greats });
  return { title: t('generation', { n: generation }), sub };
}
