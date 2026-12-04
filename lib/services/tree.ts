import { query } from '@/lib/db/connection';
import { resolveTreeScope } from '@/lib/db/queries/trees';
import { NotFoundError } from '@/lib/data/errors';
import { formatYearForDisplay, parseDateComponents } from '@/lib/date-utils';
import { displayFullName } from '@/lib/utils/names';
import type { Person, Family } from '@/lib/db/schema';
import { TREE_SECOND_NAME_TYPES, type TreeData, type TreeNode, type Spouse, type FocusTrees, type TreeLifespan, type TreeCardNames, type TreeSecondNameType, type TreeCardFacts, type ChartEdgeParentFamily, type ChartEdgeChild, type ChartEdgePerson } from '@/app/components/tree/types';
import { getTreeCardNameVariants } from '@/lib/db/queries/name-variants';
import { getTreeCardFacts, type TreeCardFactRow } from '@/lib/db/queries/tree-card-facts';
import { primaryPhotoJoin } from '@/lib/db/queries/media-tags';
import { pickDefaultRoot } from '@/lib/tree/defaultRoot';
import { getFamilyEndDates } from '@/lib/db/queries/families';
import { countsAsStepChild, type GuardMarriage } from '@/lib/tree/stepChildGuard';

/**
 * The columns the tree is built from. The whole tree is read on every load, so
 * the reads name them instead of taking `p.*` / `f.*`: notes, raw GEDCOM and the
 * place texts never reach a tree node (#1270).
 */
type TreePerson = Pick<Person, 'Id' | 'FirstName' | 'LastName' | 'Sex' | 'BirthDate' | 'DeathDate' | 'IsDeceased'> & {
  EffectiveFirstName: string | null;
  Nickname: string | null;
  AllNames: string | null;
};
type TreeFamily = Pick<Family, 'Id' | 'Partner1Id' | 'Partner2Id' | 'MarriageDate'>;

/** Normalised helper — Partner1Id is canonical; HusbandId/WifeId are legacy aliases. */
function p1(fam: TreeFamily): number | null { return fam.Partner1Id; }
function p2(fam: TreeFamily): number | null { return fam.Partner2Id; }

interface PersonWithFamilies extends TreePerson {
  /** Every family the person is a partner in, in marriage order (#348). */
  families: (TreeFamily & { partner?: TreePerson; children: TreePerson[] })[];
}

/** A comparable key for a marriage date, or null when it has no readable year. */
function marriageKey(date: string | null | undefined): number | null {
  const d = parseDateComponents(date);
  return d ? d.year * 10000 + (d.month ?? 0) * 100 + (d.day ?? 0) : null;
}

/**
 * Families in marriage order, earliest first (#348). An undated marriage keeps
 * its stored slot: the dated ones are sorted among the slots they already held.
 */
export function inMarriageOrder<F extends { MarriageDate?: string | null }>(fams: F[]): F[] {
  const keyed = fams.map((f) => ({ f, key: marriageKey(f.MarriageDate) }));
  const dated = keyed.filter((k) => k.key !== null).sort((a, b) => a.key! - b.key!);
  let next = 0;
  return keyed.map((k) => (k.key === null ? k.f : dated[next++].f));
}

export interface GetTreeServiceParams {
  id?: number | null;
  /** 'descendants' | 'ancestors' | 'focus'; anything else collapses to 'descendants'. */
  mode: string;
  requestedTreeId: number | null;
  requestedOwnerId: number | null;
  currentUserId: number;
}

/** GET /api/tree logic: load all people/families for the tree owner, build the TreeData payload. */
export async function getTreeService(params: GetTreeServiceParams): Promise<TreeData> {
  const { id, requestedTreeId, requestedOwnerId, currentUserId } = params;
  const mode = (['descendants', 'ancestors', 'focus'].includes(params.mode)
    ? params.mode
    : 'descendants') as 'descendants' | 'ancestors' | 'focus';

  const scope = await resolveTreeScope(
    { treeId: requestedTreeId, ownerId: requestedOwnerId },
    currentUserId
  );
  const treeId = scope.treeId;

  const [peopleRes, familiesRes, fpRes, photosRes, variantRows, factRows, endDates] = await Promise.all([
    query(
      // One grouped pass over the tree's name variants, joined once, instead of
      // three lookups per person (#1270). A person has at most one primary name
      // (idx_namevariant_one_primary), so MAX picks it.
      `SELECT p."Id", p."FirstName", p."LastName", p."Sex", p."BirthDate", p."DeathDate", p."IsDeceased",
              COALESCE(n."PrimaryName", p."FirstName") AS "EffectiveFirstName",
              n."Nickname", n."AllNames"
       FROM "People" p
       LEFT JOIN (
         SELECT nv."PersonId",
                MAX(nv."Name") FILTER (WHERE nv."IsPrimary" = 1) AS "PrimaryName",
                MAX(nv."Name") FILTER (WHERE nv."IsPrimary" = 1 AND nv."Type" = 'Nickname') AS "Nickname",
                string_agg(nv."Name", ' ') AS "AllNames"
           FROM "NameVariant" nv
          WHERE nv."PersonId" IN (SELECT "Id" FROM "People" WHERE "TreeId" = $1)
          GROUP BY nv."PersonId"
       ) n ON n."PersonId" = p."Id"
       WHERE p."TreeId" = $1`,
      [treeId]
    ),
    query(`SELECT f."Id", f."Partner1Id", f."Partner2Id", f."MarriageDate" FROM "Families" f WHERE f."TreeId" = $1 ORDER BY f."Id"`, [treeId]),
    query(
      `SELECT fp."FamiliesAsChildId", fp."ChildrenId", fp."Partner1Relationship", fp."Partner2Relationship" FROM "FamilyPerson" fp
       INNER JOIN "Families" f ON fp."FamiliesAsChildId" = f."Id"
       WHERE f."TreeId" = $1`,
      [treeId]
    ),
    query(
      `SELECT p."Id" AS "PersonId", m."Id", m."FocalX", m."FocalY", m."FocalRadius"
       FROM "People" p
       ${primaryPhotoJoin('p', 'p."TreeId"', 'm')}
       WHERE p."TreeId" = $1 AND m."Id" IS NOT NULL
       ORDER BY p."Id"`,
      [treeId]
    ),
    getTreeCardNameVariants(treeId),
    getTreeCardFacts(treeId),
    getFamilyEndDates(treeId),
  ]);

  const allPeople = peopleRes.rows as TreePerson[];
  const allFamilies = familiesRes.rows as TreeFamily[];
  const familyPersons = fpRes.rows as {
    FamiliesAsChildId: number; ChildrenId: number;
    Partner1Relationship: string | null; Partner2Relationship: string | null;
  }[];
  const primaryPhotos = photosRes.rows as {
    Id: number; PersonId: number; FocalX?: number; FocalY?: number; FocalRadius?: number;
  }[];

  // Index FamilyPerson once so relationship lookups are O(1) instead of scanning
  // all FamilyPerson rows per family (the ancestor/focus builders previously did
  // `familyPersons.filter(...)` inside loops over `allFamilies` — O(families ×
  // familyPersons) per node — audit #8). childrenByFamilyId preserves
  // familyPersons order; familiesByChildId is built by iterating allFamilies so
  // its lists keep allFamilies order (what the old `allFamilies.filter` returned).
  const childrenByFamilyId = new Map<number, number[]>();
  for (const fp of familyPersons) {
    let kids = childrenByFamilyId.get(fp.FamiliesAsChildId);
    if (!kids) childrenByFamilyId.set(fp.FamiliesAsChildId, kids = []);
    kids.push(fp.ChildrenId);
  }
  // Which partners of a family the child is a stepchild of (#982 values).
  const stepLinks = new Map<string, { partner1: boolean; partner2: boolean }>();
  for (const fp of familyPersons) {
    const partner1 = fp.Partner1Relationship === 'Step';
    const partner2 = fp.Partner2Relationship === 'Step';
    if (partner1 || partner2) stepLinks.set(`${fp.FamiliesAsChildId}-${fp.ChildrenId}`, { partner1, partner2 });
  }
  /** Whether `childId` is `partnerId`'s stepchild in `fam`. */
  const isStepOf = (fam: TreeFamily, childId: number, partnerId: number | null | undefined): boolean => {
    if (!partnerId) return false;
    const link = stepLinks.get(`${fam.Id}-${childId}`);
    if (!link) return false;
    return (p1(fam) === partnerId && link.partner1) || (p2(fam) === partnerId && link.partner2);
  };
  // A child's non-birth link to each partner of a parent family (#376): the fan
  // chart names it in words. Birth and Unknown leave no entry.
  const NON_BIRTH = ['Adoption', 'Foster', 'Step', 'Guardian'];
  const parentLinks = new Map<string, [string | null, string | null]>();
  for (const fp of familyPersons) {
    const r1 = NON_BIRTH.includes(fp.Partner1Relationship ?? '') ? fp.Partner1Relationship : null;
    const r2 = NON_BIRTH.includes(fp.Partner2Relationship ?? '') ? fp.Partner2Relationship : null;
    if (r1 || r2) parentLinks.set(`${fp.FamiliesAsChildId}-${fp.ChildrenId}`, [r1, r2]);
  }
  const familiesByChildId = new Map<number, TreeFamily[]>();
  for (const fam of allFamilies) {
    for (const childId of childrenByFamilyId.get(fam.Id) ?? []) {
      let fams = familiesByChildId.get(childId);
      if (!fams) familiesByChildId.set(childId, fams = []);
      fams.push(fam);
    }
  }

  const photoMap = new Map<number, number>();
  const focalMap = new Map<number, { x: number; y: number; r: number | null }>();
  for (const photo of primaryPhotos) {
    if (photo.PersonId) {
      photoMap.set(photo.PersonId, photo.Id);
      focalMap.set(photo.PersonId, {
        x: photo.FocalX ?? 50,
        y: photo.FocalY ?? 50,
        r: photo.FocalRadius ?? null,
      });
    }
  }

  const cardNames = buildCardNames(allPeople, variantRows);
  const cardFacts = buildCardFacts(factRows);

  const personMap = new Map<number, PersonWithFamilies>();
  for (const p of allPeople) {
    personMap.set(p.Id, { ...p, families: [] });
  }

  for (const fam of allFamilies) {
    const children = (childrenByFamilyId.get(fam.Id) ?? [])
      .map(cid => personMap.get(cid))
      .filter(Boolean) as TreePerson[];

    const famP1 = p1(fam); const famP2 = p2(fam);
    if (famP1 && personMap.has(famP1)) {
      personMap.get(famP1)!.families.push({ ...fam, partner: famP2 ? personMap.get(famP2) : undefined, children });
    }
    if (famP2 && famP2 !== famP1 && personMap.has(famP2)) {
      personMap.get(famP2)!.families.push({ ...fam, partner: famP1 ? personMap.get(famP1) : undefined, children });
    }
  }
  for (const person of personMap.values()) person.families = inMarriageOrder(person.families);

  let root: PersonWithFamilies | undefined;
  if (id) root = personMap.get(id);
  if (!root) {
    // No root asked for, or one not in this tree (#1055): the ancestor with the
    // most generations of descendants.
    const fallback = pickDefaultRoot(personMap.keys(), allFamilies, childrenByFamilyId);
    if (fallback !== undefined) root = personMap.get(fallback);
  }
  if (!root) throw new NotFoundError('No root person found');

  const childIds = new Set(familyPersons.map(fp => fp.ChildrenId));
  const parentIds = new Set<number>();
  const spouseIds = new Set<number>();
  for (const fam of allFamilies) {
    const famP1 = p1(fam); const famP2 = p2(fam);
    if (famP1) spouseIds.add(famP1);
    if (famP2) spouseIds.add(famP2);
    const famChildren = childrenByFamilyId.get(fam.Id) ?? [];
    if (famChildren.length > 0) {
      if (famP1) parentIds.add(famP1);
      if (famP2) parentIds.add(famP2);
    }
  }

  const roots = Array.from(personMap.values())
    .filter(p => !childIds.has(p.Id))
    .sort((a, b) => displayFullName(a).localeCompare(displayFullName(b)))
    .map(p => ({ id: p.Id, name: displayFullName(p) }));

  // Mutable visited-ID set reset between the left/right/center subtrees in focus mode.
  const visitedIds = new Set<number>();

  function lifespanOf(p: TreePerson): TreeLifespan {
    const year = (d: string | null | undefined) => {
      const y = d ? formatYearForDisplay(d) : '?';
      return y === '?' ? null : y;
    };
    return { birth: year(p.BirthDate), death: year(p.DeathDate), deceased: p.IsDeceased === 1 };
  }

  function computeAge(p: TreePerson): number | string | undefined {
    const birth = parseDateComponents(p.BirthDate);
    if (!birth) return undefined;

    let endYear: number, endMonth: number | undefined, endDay: number | undefined;
    if (p.DeathDate) {
      const death = parseDateComponents(p.DeathDate);
      if (!death) return undefined;
      endYear = death.year; endMonth = death.month; endDay = death.day;
    } else if (p.IsDeceased !== 1) {
      const now = new Date();
      endYear = now.getFullYear(); endMonth = now.getMonth() + 1; endDay = now.getDate();
    } else {
      return undefined;
    }

    let age = endYear - birth.year;
    if (birth.month !== undefined && endMonth !== undefined) {
      if (endMonth < birth.month || (endMonth === birth.month && (endDay ?? 31) < (birth.day ?? 1))) {
        age--;
      }
    }
    if (age < 0) return undefined;

    if (age < 2 && birth.month !== undefined && endMonth !== undefined) {
      const months =
        (endYear - birth.year) * 12 +
        (endMonth - birth.month) -
        ((endDay ?? 31) < (birth.day ?? 1) ? 1 : 0);
      return months >= 0 ? `${months}mo` : undefined;
    }
    return age;
  }

  function getFocal(personId: number) {
    const f = focalMap.get(personId);
    return f ? { focalX: f.x, focalY: f.y, focalRadius: f.r } : {};
  }

  function deceased(v: number | null | undefined): boolean | null {
    return v === 1 ? true : v === 0 ? false : null;
  }

  function birthYearOf(p: TreePerson): number | undefined {
    return parseDateComponents(p.BirthDate)?.year;
  }

  function spouseOf(partner: TreePerson, children: TreePerson[], marriageDate?: string | null): TreeNode['spouses'][number] {
    const marriageYear = parseDateComponents(marriageDate)?.year;
    return {
      ...(marriageYear !== undefined ? { marriageYear } : {}),
      id: partner.Id, name: displayFullName(partner), photoMediaId: photoMap.get(partner.Id) ?? null,
      ...getFocal(partner.Id), sex: partner.Sex, lifespan: lifespanOf(partner),
      age: computeAge(partner), birthYear: birthYearOf(partner),
      isDeceased: deceased(partner.IsDeceased), hasChildren: children.length > 0,
    };
  }

  /**
   * A person's children, each once, with the parent their line drops beside.
   * A child recorded in two of the person's families (the GEDCOM lists a
   * mother's children in her own family and again in her marriage to their
   * stepfather) is drawn from the family where neither partner is a
   * step-parent, else the first. A child who is the person's stepchild there
   * (`_FREL Step`, #982) is a faded step-child hanging from their birth
   * parent's card (#350); one who is only the partner's stepchild drops from
   * the person alone, since the partner isn't their parent.
   */
  function childLinksOf(p: PersonWithFamilies): { child: TreePerson; otherParentId?: number; step: boolean; link?: TreeNode['childLink'] }[] {
    type Link = { fam: (typeof p.families)[number]; child: TreePerson; mine: boolean; theirs: boolean };
    const best = new Map<number, Link>();
    const rank = (l: Link) => (l.mine ? 2 : 0) + (l.theirs ? 1 : 0);
    const order: number[] = [];
    for (const fam of p.families) {
      const other = p1(fam) === p.Id ? p2(fam) : p1(fam);
      for (const child of fam.children || []) {
        const link: Link = { fam, child, mine: isStepOf(fam, child.Id, p.Id), theirs: isStepOf(fam, child.Id, other) };
        const prev = best.get(child.Id);
        if (!prev) order.push(child.Id);
        if (!prev || rank(link) < rank(prev)) best.set(child.Id, link);
      }
    }
    return order.map((id) => {
      const { fam, child, mine, theirs } = best.get(id)!;
      const other = (p1(fam) === p.Id ? p2(fam) : p1(fam)) ?? undefined;
      // The child's non-birth link to this person other than Step (#409): the hourglass keeps an adopted child, named so.
      const own = parentLinks.get(`${fam.Id}-${child.Id}`)?.[p1(fam) === p.Id ? 0 : 1];
      const link = own && own !== 'Step' ? own as NonNullable<TreeNode['childLink']> : undefined;
      return { child, otherParentId: theirs && !mine ? undefined : other, step: mine, ...(link ? { link } : {}) };
    });
  }

  /** A family as the stepchild guard reads it. */
  const guardOf = (fam: TreeFamily): GuardMarriage => ({ id: fam.Id, marriageDate: fam.MarriageDate, endDate: endDates.get(fam.Id) });

  /**
   * A person's implied stepchildren (#366, ADR 0058): each spouse's children from
   * their other families who aren't the person's own child, nor the spouse's own
   * stepchild there, and who pass the timing guard for that marriage. Each hangs
   * from the spouse (their birth parent), as a recorded stepchild does. `own` is
   * the set of children the person already has a line to.
   */
  function impliedStepChildrenOf(p: PersonWithFamilies, own: Set<number>): { child: TreePerson; otherParentId: number }[] {
    const out: { child: TreePerson; otherParentId: number }[] = [];
    const seen = new Set(own);
    seen.add(p.Id);
    for (const fam of p.families) {
      const spouse = fam.partner ? personMap.get(fam.partner.Id) : undefined;
      if (!spouse) continue;
      const theirs = spouse.families.map(guardOf);
      for (const other of spouse.families) {
        if (other.Id === fam.Id || other.partner?.Id === p.Id) continue;
        for (const child of other.children) {
          if (seen.has(child.Id) || isStepOf(other, child.Id, spouse.Id)) continue;
          if (!countsAsStepChild(child.BirthDate, guardOf(fam), theirs)) continue;
          seen.add(child.Id);
          out.push({ child, otherParentId: spouse.Id });
        }
      }
    }
    return out;
  }

  /**
   * Implied stepchildren wait until the rest of the chart is built (#366): a child
   * a spouse had with someone else is often drawn in their own birth line on the
   * same chart (two brothers who married the same woman in turn), and must stand
   * there in full, not as a stepchild with a repeat where they belong.
   * `buildTree` drains the queue: a child not drawn by then hangs from the spouse.
   */
  type Deferred = { node: TreeNode; child: PersonWithFamilies; otherParentId: number; stopAtId?: number; excludeAsSpouse: Set<number>; excludeChildIds: Set<number> };
  const deferred: Deferred[] = [];
  function buildTree(build: () => TreeNode): TreeNode {
    deferred.length = 0;
    const tree = build();
    while (deferred.length > 0) {
      const d = deferred.shift()!;
      if (visitedIds.has(d.child.Id)) continue;
      const built = buildNode(d.child, d.otherParentId, d.stopAtId, d.excludeAsSpouse, d.excludeChildIds);
      d.node.children = [...(d.node.children ?? []), { ...built, step: true }];
    }
    return tree;
  }

  function buildNode(
    p: PersonWithFamilies,
    otherParentId?: number,
    stopAtId?: number,
    excludeAsSpouse: Set<number> = new Set(),
    excludeChildIds: Set<number> = new Set(),
  ): TreeNode {
    if (visitedIds.has(p.Id)) {
      return {
        id: p.Id, name: displayFullName(p), photoMediaId: photoMap.get(p.Id) ?? null,
        ...getFocal(p.Id), sex: p.Sex, lifespan: lifespanOf(p), age: computeAge(p),
        birthYear: birthYearOf(p), isDeceased: deceased(p.IsDeceased), spouses: [], otherParentId, repeat: true,
      };
    }
    visitedIds.add(p.Id);

    const children: TreeNode[] = [];
    let implied: { child: TreePerson; otherParentId: number }[] = [];
    if (stopAtId === undefined || p.Id !== stopAtId) {
      const links = childLinksOf(p);
      implied = impliedStepChildrenOf(p, new Set(links.map((l) => l.child.Id)))
        .filter((l) => !excludeChildIds.has(l.child.Id));
      for (const { child, otherParentId: childOtherParentId, step, link } of links) {
        if (excludeChildIds.has(child.Id) && child.Id !== stopAtId) continue;
        const childPerson = personMap.get(child.Id);
        if (childPerson) {
          const node = buildNode(childPerson, childOtherParentId, stopAtId, excludeAsSpouse, excludeChildIds);
          children.push(step ? { ...node, step: true } : link ? { ...node, childLink: link } : node);
        }
      }
    }

    const spouses: TreeNode['spouses'] = [];
    const processedSpouseIds = new Set<number>();
    for (const fam of p.families) {
      if (fam.partner && !processedSpouseIds.has(fam.partner.Id) && !excludeAsSpouse.has(fam.partner.Id)) {
        processedSpouseIds.add(fam.partner.Id);
        spouses.push(spouseOf(fam.partner, fam.children, fam.MarriageDate));
      }
    }

    const node: TreeNode = {
      id: p.Id, name: displayFullName(p), photoMediaId: photoMap.get(p.Id) ?? null,
      ...getFocal(p.Id), sex: p.Sex, lifespan: lifespanOf(p), age: computeAge(p),
      birthYear: birthYearOf(p), isDeceased: deceased(p.IsDeceased),
      spouses, otherParentId, children: children.length > 0 ? children : undefined,
    };
    for (const l of implied) {
      const child = personMap.get(l.child.Id);
      if (child) deferred.push({ node, child, otherParentId: l.otherParentId, stopAtId, excludeAsSpouse, excludeChildIds });
    }
    return node;
  }

  function buildAncestorNode(p: PersonWithFamilies, isRoot = false): TreeNode {
    if (visitedIds.has(p.Id)) {
      return {
        id: p.Id, name: displayFullName(p), photoMediaId: photoMap.get(p.Id) ?? null,
        ...getFocal(p.Id), sex: p.Sex, lifespan: lifespanOf(p), age: computeAge(p),
        birthYear: birthYearOf(p), isDeceased: deceased(p.IsDeceased), spouses: [], repeat: true,
      };
    }
    visitedIds.add(p.Id);

    const parentFamilies = familiesByChildId.get(p.Id) ?? [];

    const ancestors: TreeNode[] = [];
    const spouses: TreeNode['spouses'] = [];
    const processedSpouseIds = new Set<number>();

    parentFamilies.forEach((fam, fi) => {
      const links = parentLinks.get(`${fam.Id}-${p.Id}`);
      // Which parent family a parent came from, only when there are several, and a
      // non-birth link to them (#376): the fan chart picks one family and says so.
      const tag = (node: TreeNode, link: string | null | undefined): TreeNode => {
        if (parentFamilies.length > 1) node.parentFamily = fi;
        if (link) node.parentLink = link as NonNullable<TreeNode['parentLink']>;
        return node;
      };
      const famP1 = p1(fam); const famP2 = p2(fam);
      if (famP1 && personMap.has(famP1)) ancestors.push(tag(buildAncestorNode(personMap.get(famP1)!, false), links?.[0]));
      if (famP2 && personMap.has(famP2)) ancestors.push(tag(buildAncestorNode(personMap.get(famP2)!, false), links?.[1]));
    });

    if (isRoot) {
      for (const fam of p.families) {
        if (fam.partner && !processedSpouseIds.has(fam.partner.Id)) {
          processedSpouseIds.add(fam.partner.Id);
          spouses.push(spouseOf(fam.partner, fam.children, fam.MarriageDate));
        }
      }
    }

    let siblings: NonNullable<TreeNode['siblings']> | undefined;
    if (isRoot) {
      const siblingList: NonNullable<TreeNode['siblings']> = [];
      const processedSiblingIds = new Set<number>([p.Id]);
      for (const fam of parentFamilies) {
        const famP2 = p2(fam); const famP1 = p1(fam);
        const connectingParentId = (famP2 && personMap.has(famP2))
          ? famP2
          : (famP1 && personMap.has(famP1) ? famP1 : null);
        if (!connectingParentId) continue;
        const famChildIds = childrenByFamilyId.get(fam.Id) ?? [];
        for (const childId of famChildIds) {
          if (!processedSiblingIds.has(childId) && personMap.has(childId)) {
            processedSiblingIds.add(childId);
            const sib = personMap.get(childId)!;
            siblingList.push({
              id: sib.Id, name: displayFullName(sib), photoMediaId: photoMap.get(sib.Id) ?? null,
              ...getFocal(sib.Id), sex: sib.Sex, lifespan: lifespanOf(sib),
              age: computeAge(sib), birthYear: birthYearOf(sib),
              isDeceased: deceased(sib.IsDeceased), connectingParentId,
            });
          }
        }
      }
      if (siblingList.length > 0) siblings = siblingList;
    }

    return {
      id: p.Id, name: displayFullName(p), photoMediaId: photoMap.get(p.Id) ?? null,
      ...getFocal(p.Id), sex: p.Sex, lifespan: lifespanOf(p), age: computeAge(p),
      birthYear: birthYearOf(p), isDeceased: deceased(p.IsDeceased),
      spouses, children: ancestors.length > 0 ? ancestors : undefined,
      ...(siblings ? { siblings } : {}),
    };
  }

  // Root each focus side-cluster ONE generation above the focus person's parent —
  // i.e. at the grandparent — so that `buildNode` from there yields the grandparent's
  // full DESCENDANT subtree: the parent's siblings (aunts/uncles) and their children
  // (cousins). That collateral breadth is the point of focus view; a pure direct-line
  // chain (see #219 / #347) renders as a bare one-node-per-generation string and was
  // reverted. Depth stays capped at 2 ancestor generations by construction; the depth
  // slider (pruneFocusDepth / focusMaxDepth) trims this shape client-side and needs no
  // changes — focusMaxDepth simply reports the real 2-generation extent.
  // If the person has no parents recorded, fall back to the person themselves.
  function findAncestorSubtreeRoot(person: PersonWithFamilies): PersonWithFamilies {
    const gpFamilies = [...(familiesByChildId.get(person.Id) ?? [])]
      .sort((a, b) => a.Id - b.Id);
    const gf = gpFamilies[0];
    if (gf) {
      const gfP1 = p1(gf); const gfP2 = p2(gf);
      const gp =
        (gfP1 && personMap.has(gfP1))
          ? personMap.get(gfP1)!
          : (gfP2 && personMap.has(gfP2))
            ? personMap.get(gfP2)!
            : null;
      if (gp) return gp;
    }
    return person;
  }

  let leftTree: TreeNode | null = null;
  let rightTree: TreeNode | null = null;
  let centerTree: TreeNode | null = null;
  let focusLeftParentId: number | null = null;
  let focusRightParentId: number | null = null;

  if (mode === 'focus') {
    const focusParentFamilies = [...(familiesByChildId.get(root!.Id) ?? [])]
      .sort((a, b) => a.Id - b.Id);

    const parentPersons: PersonWithFamilies[] = [];
    for (const fam of focusParentFamilies) {
      const famP1 = p1(fam); const famP2 = p2(fam);
      if (famP1 && personMap.has(famP1)) {
        const pp = personMap.get(famP1)!;
        if (!parentPersons.find(x => x.Id === pp.Id)) parentPersons.push(pp);
      }
      if (famP2 && personMap.has(famP2)) {
        const pp = personMap.get(famP2)!;
        if (!parentPersons.find(x => x.Id === pp.Id)) parentPersons.push(pp);
      }
      if (parentPersons.length >= 2) break;
    }

    const leftExclude = parentPersons.length > 1 ? new Set([parentPersons[1].Id]) : new Set<number>();
    const rightExclude = parentPersons.length > 1 ? new Set([parentPersons[0].Id]) : new Set<number>();

    if (parentPersons.length > 0) {
      focusLeftParentId = parentPersons[0].Id;
      visitedIds.clear();
      leftTree = buildTree(() => buildNode(findAncestorSubtreeRoot(parentPersons[0]), undefined, parentPersons[0].Id, leftExclude));
    }
    if (parentPersons.length > 1) {
      focusRightParentId = parentPersons[1].Id;
      visitedIds.clear();
      rightTree = buildTree(() => buildNode(findAncestorSubtreeRoot(parentPersons[1]), undefined, parentPersons[1].Id, rightExclude));
    }

    visitedIds.clear();
    const centerRoot = parentPersons.length > 0 ? parentPersons[0] : root;
    centerTree = buildTree(() => buildNode(centerRoot));
  }

  const treeData =
    mode === 'focus'
      ? (leftTree ?? rightTree ?? centerTree ?? buildTree(() => buildNode(root)))
      : mode === 'ancestors'
        ? buildAncestorNode(root, true)
        : buildTree(() => buildNode(root));

  const parentFamilies = familiesByChildId.get(root!.Id) ?? [];

  const parents: { id: number; name: string }[] = [];
  for (const fam of parentFamilies) {
    const famP1 = p1(fam); const famP2 = p2(fam);
    if (famP1 && personMap.has(famP1)) {
      parents.push({ id: famP1, name: displayFullName(personMap.get(famP1)!) });
    }
    if (famP2 && personMap.has(famP2)) {
      parents.push({ id: famP2, name: displayFullName(personMap.get(famP2)!) });
    }
  }

  // The chart-edge stubs (#367): where "up a generation" and "down a generation" go.
  const edgePerson = (p: TreePerson): ChartEdgePerson => ({ id: p.Id, name: displayFullName(p), given: p.EffectiveFirstName || p.FirstName || displayFullName(p) });
  const KIND_ORDER: ChartEdgeParentFamily['kind'][] = ['Birth', 'Adoption', 'Foster', 'Step', 'Guardian', 'Unknown'];
  const rootParentFamilies: ChartEdgeParentFamily[] = [];
  for (const fam of parentFamilies) {
    const people = [p1(fam), p2(fam)].map((id) => (id ? personMap.get(id) : undefined)).filter((x): x is PersonWithFamilies => !!x);
    if (people.length === 0) continue;
    const link = familyPersons.find((fp) => fp.FamiliesAsChildId === fam.Id && fp.ChildrenId === root!.Id);
    const rels = [link?.Partner1Relationship, link?.Partner2Relationship].map((r) => r || 'Birth');
    const kind = (KIND_ORDER.slice(1).find((k) => rels.includes(k) && k !== 'Unknown')
      ?? (rels.every((r) => r === 'Unknown') ? 'Unknown' : 'Birth')) as ChartEdgeParentFamily['kind'];
    rootParentFamilies.push({ kind, rootOn: people[0].Id, parents: people.map(edgePerson) });
  }
  rootParentFamilies.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
  const rootChildren: ChartEdgeChild[] = [];
  for (const fam of root.families) {
    for (const child of fam.children) {
      if (rootChildren.some((c) => c.id === child.Id) || isStepOf(fam, child.Id, root.Id)) continue;
      rootChildren.push({ ...edgePerson(child), birthYear: birthYearOf(child), ...(fam.partner ? { otherParent: edgePerson(fam.partner) } : {}) });
    }
  }
  rootChildren.sort((a, b) => (a.birthYear ?? 1e9) - (b.birthYear ?? 1e9));

  const allPeopleList = Array.from(personMap.values())
    .sort((a, b) => displayFullName(a).localeCompare(displayFullName(b)))
    .map(p => ({
      id: p.Id,
      name: displayFullName(p),
      allNames: p.AllNames ?? null,
      isRoot: !childIds.has(p.Id),
      isLeaf: !parentIds.has(p.Id),
      hasAncestors: childIds.has(p.Id),
      hasDescendants: parentIds.has(p.Id),
      isIsolated: !childIds.has(p.Id) && !parentIds.has(p.Id) && !spouseIds.has(p.Id),
    }));

  const currentPersonIsRoot = !childIds.has(root.Id);
  const currentPersonIsLeaf = !parentIds.has(root.Id);
  const currentPersonHasSpouses =
    root.families.length > 0;

  let suggestedMode: 'descendants' | 'ancestors' | 'focus' = mode === 'focus' ? 'focus' : mode;
  // An EXPLICIT ?mode=focus is never second-guessed. Without this, the heuristics
  // below rewrite suggestedMode to 'ancestors' for a leaf (no descendants), and the
  // client's suggested-mode reload path then kicks the user straight back out of
  // focus view on every restore — making focus unusable for childless people.
  const explicitFocus = params.mode === 'focus';
  if (!explicitFocus && (!id || ['descendants', 'ancestors', 'focus'].includes(params.mode))) {
    if (!currentPersonIsRoot && !currentPersonIsLeaf) {
      suggestedMode = 'focus';
    } else if (currentPersonIsRoot && currentPersonIsLeaf) {
      if (currentPersonHasSpouses) {
        const spouseWithTree = root.families.find(fam => {
          const spouseId = p1(fam) === root!.Id ? p2(fam) : p1(fam);
          if (!spouseId) return false;
          return childIds.has(spouseId) || parentIds.has(spouseId);
        });
        if (spouseWithTree) {
          const spouseId = p1(spouseWithTree) === root.Id ? p2(spouseWithTree) : p1(spouseWithTree);
          if (spouseId && childIds.has(spouseId)) suggestedMode = 'ancestors';
          else if (spouseId && parentIds.has(spouseId)) suggestedMode = 'descendants';
        }
      }
    } else if (currentPersonIsLeaf && !currentPersonIsRoot) {
      // A leaf (no descendants) still gets focus by default: its side clusters are
      // rooted at the grandparents, so the view shows the parents' generation and
      // their collateral lines rather than the bare upward chain 'ancestors' gives.
      suggestedMode = 'focus';
    } else if (currentPersonIsRoot && !currentPersonIsLeaf) {
      suggestedMode = 'descendants';
    }
  }

  const focusTrees: FocusTrees | undefined =
    mode === 'focus' && centerTree
      ? (focusLeftParentId !== null || focusRightParentId !== null
          ? {
              stage: 'D' as const,
              left: leftTree,
              right: rightTree,
              center: centerTree,
              focusPersonId: root.Id,
              leftParentId: focusLeftParentId,
              rightParentId: focusRightParentId,
            }
          : {
              stage: 'A' as const,
              center: centerTree,
              focusPersonId: root.Id,
            })
      : undefined;

  markOtherMarriages([treeData, ...(focusTrees ? [focusTrees.center, ...('left' in focusTrees ? [focusTrees.left, focusTrees.right] : [])] : [])], personMap, {
    spouse: (partner) => spouseOf(partner, []),
    child: (person, repeat) => ({
      id: person.Id, name: displayFullName(person), photoMediaId: photoMap.get(person.Id) ?? null,
      ...getFocal(person.Id), sex: person.Sex, lifespan: lifespanOf(person), age: computeAge(person),
      birthYear: birthYearOf(person), isDeceased: deceased(person.IsDeceased), spouses: [],
      ...(repeat ? { repeat: true } : {}),
    }),
  });

  return {
    tree: treeData,
    roots,
    currentRootId: root.Id,
    currentMode: mode,
    suggestedMode,
    parents,
    rootParentFamilies,
    rootChildren,
    allPeople: allPeopleList,
    ...(focusTrees ? { focusTrees } : {}),
    cardNames,
    cardFacts,
  };
}

/**
 * The stacked-card hint (#349): flag a partner card whose person has another
 * marriage that isn't drawn on this chart. A marriage counts as drawn when that
 * couple appears together anywhere in the payload; a family with no other
 * partner counts when it has a child who isn't on the chart.
 *
 * Each such marriage with a known partner also rides along as
 * `Spouse.otherFamilies` (#350): that partner and their children, one level
 * deep, for the Display menu's faded step-family. A child already on the chart
 * comes as a repeat (#13).
 */
function markOtherMarriages(
  trees: (TreeNode | null | undefined)[],
  personMap: Map<number, PersonWithFamilies>,
  build: { spouse: (p: TreePerson) => Spouse; child: (p: TreePerson, repeat: boolean) => TreeNode },
): void {
  const drawn = new Set<string>();
  const drawnPeople = new Set<number>();
  const couple = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  const walk = (n: TreeNode | null | undefined, visit: (n: TreeNode) => void) => {
    if (!n) return;
    visit(n);
    n.children?.forEach((c) => walk(c, visit));
  };
  for (const t of trees) {
    walk(t, (n) => {
      drawnPeople.add(n.id);
      n.spouses.forEach((s) => { drawn.add(couple(n.id, s.id)); drawnPeople.add(s.id); });
    });
  }
  for (const t of trees) {
    walk(t, (n) => {
      for (const s of n.spouses) {
        const others = (personMap.get(s.id)?.families ?? []).filter((f) => {
          const partnerId = f.partner?.Id;
          if (partnerId === n.id) return false;
          // A family with no other partner counts for children not on the chart:
          // a mother's children listed again in her marriage are drawn there.
          return partnerId === undefined ? f.children.some((c) => !drawnPeople.has(c.Id)) : !drawn.has(couple(s.id, partnerId));
        });
        if (others.length === 0) continue;
        s.otherMarriage = true;
        const withPartner = others.filter((f) => f.partner);
        if (withPartner.length > 0) {
          s.otherFamilies = withPartner.map((f) => ({
            partner: build.spouse(f.partner!),
            children: f.children.map((c) => build.child(c, drawnPeople.has(c.Id))),
          }));
        }
      }
    });
  }
}

/** The town of a place name: its first part ("Lviv" of "Lviv, Lviv Oblast, Ukraine"). */
export function townOf(place: string | null): string | undefined {
  const town = place?.split(',')[0]?.trim();
  return town ? town : undefined;
}

/** The facts for the cards' line under the name (#12), keyed by person; places as towns. */
function buildCardFacts(rows: readonly TreeCardFactRow[]): Record<number, TreeCardFacts> {
  const out: Record<number, TreeCardFacts> = {};
  for (const r of rows) {
    const facts: TreeCardFacts = {
      ...(r.Occupation ? { occupation: r.Occupation } : {}),
      ...(townOf(r.Residence) ? { residence: townOf(r.Residence) } : {}),
      ...(townOf(r.BirthPlace) ? { birthplace: townOf(r.BirthPlace) } : {}),
    };
    if (Object.keys(facts).length > 0) out[r.PersonId] = facts;
  }
  return out;
}

const SECOND_NAME_TYPES: ReadonlySet<string> = new Set(TREE_SECOND_NAME_TYPES);

/**
 * The names for the cards' optional second line (#Display "Second name"). For each
 * type: the preferred variant, else the first recorded, skipping one that is
 * already the main line's first name. A preferred nickname is never skipped: with
 * Nickname chosen the main line shows `original` instead of the merged name.
 */
function buildCardNames(
  people: TreePerson[],
  variants: Array<{ PersonId: number; Type: string; Name: string; IsPrimary: number }>,
): Record<number, TreeCardNames> {
  const byId = new Map(people.map((p) => [p.Id, p]));
  const out: Record<number, TreeCardNames> = {};
  for (const v of variants) {
    const p = byId.get(v.PersonId);
    const name = (v.Name ?? '').trim();
    if (!p || !name || !SECOND_NAME_TYPES.has(v.Type)) continue;
    const type = v.Type as TreeSecondNameType;
    const entry = out[p.Id] ??= p.Nickname
      ? { original: displayFullName({ FirstName: p.FirstName, LastName: p.LastName }), byType: {} }
      : { byType: {} };
    if (entry.byType[type] !== undefined) continue;
    const isPreferredNickname = type === 'Nickname' && v.IsPrimary === 1;
    if (!isPreferredNickname && name === (p.EffectiveFirstName ?? p.FirstName ?? '').trim()) continue;
    entry.byType[type] = name;
  }
  for (const id of Object.keys(out)) {
    if (Object.keys(out[Number(id)].byType).length === 0) delete out[Number(id)];
  }
  return out;
}
