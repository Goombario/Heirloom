# 0058 — Step-relations on the tree are dashed, faded and named

**Date:** 2026-11-30 · **Context:** #309, #349, #350, #365, #366, #368 · **Status:** Proposed · **Area:** tree

The descendants chart grew its step-relation rules one issue at a time (#309, #349, #350), settled
from mockups of one invented blended family. #365 asked how established software draws the same
relationships before more is built on them. A survey of vendor help and forums (Family Tree Maker,
Gramps, genogram legends, FamilySearch, MyHeritage) found no published shared rule, but common ground:
a link that isn't by birth gets a dotted or dashed line (Gramps' Relationship Graph, genograms); the
extra families are off by default (Family Tree Maker's Blended Families view); a spouse's children
count as step-children without anyone recording a link (Family Tree Maker, MyHeritage); and marriage
order is said with numbers or words ("1st", "2nd") rather than left to position (genograms). The
maintainer decided on 2026-11-30 to keep the rules, close the one gap the survey showed, and fix them
here so later work builds on them.

## Decision

1. **The viewed person's own marriages are always solid**, with or without children.
2. **A line from one parent's card means that parent's alone.** A child with one known parent hangs
   from that parent's card on a solid line, dashed only where it shares a bus with a marriage's
   children.
3. **Dashes and fading mark only what isn't the viewed person's birth family:** a step-child's line
   and everything on it below, a partner's other marriage, and that marriage's children.
4. **A step-child's card also says "Step"** in words, so the kind of link never rests on a dash pattern
   or contrast alone, and still reads in an exported image.
5. **A stepchild is any child of a spouse who isn't the person's own** (#366), whether or not a Step
   link is recorded, with a timing guard: a child born before or during the marriage counts; one born
   after a recorded divorce, or after the spouse's later marriage began, doesn't; a child with no birth
   date counts. A recorded Step link always wins over the guard. The tree and the Relationship tool use
   the same rule. It reaches one level (a spouse's children); their own lines follow below them.
6. **Both extra-family switches are off by default.** "Show step-children" owns the children;
   "Show partners' other marriages" owns only the other partner and their dashed line.
7. **A person with two or more partners numbers their marriages** (#368): each spouse line starts with a
   small ring at the shared person's end, numbered in marriage order, and the partner card carries the
   same number. Hovering or selecting a partner highlights that couple's line.

## Consequences

- Imports from programs that never write Step links (most besides Family Tree Maker) still show
  step-children, and the tree agrees with the Relationship tool.
- A child born after a divorce stops being called a step-child, by the tree and by the tool.
- Numbered rings and the Step word add small marks to busy charts; both appear only where they apply.
- Rules 5 to 7 are built in the PRs that follow this record (#366, #368).

## Alternatives considered

- **Family Tree Maker's model:** a couple's children and both partners' other children shown as one
  blended group with parentage icons. Rejected: it undoes the locked #309 and #350 choices and hides
  which marriage each child belongs to.
- **Colour or icons instead of dashes.** Branch colours already carry the marriage a child belongs to;
  a second colour scheme for step-relations would clash with them and fail for colour-blind readers.
- **Recorded Step links only.** Rejected: the tree and the Relationship tool disagreed, and people had
  to add links by hand to see their step-family.
