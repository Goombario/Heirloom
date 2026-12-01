# 0059 — Every marriage of a person with several partners is coloured

**Date:** 2026-11-30 · **Context:** ADR 0032, #368 · **Status:** Proposed · **Area:** tree

ADR 0032 coloured a parent's lanes and children only when two or more of their partners had
children. A person with one child-bearing marriage and one childless one got plain lines
throughout, so the children's line read the same as the childless marriage's, and the numbered
marriage marks (#368) were all the same grey. On review, the maintainer asked for the marriages
to be told apart "like if they both had kids".

## Decision

A person with **two or more own partners** (a partner's faded other spouse, #350, doesn't count)
gets one branch colour per marriage, in marriage order, whether or not that marriage has
children. Their lanes, their marriage marks, and their direct children's lines take that colour;
in colourblind mode the children's lines and the marks take the matching shape (square, circle,
triangle, diamond). Everything else in ADR 0032 stands: the colour stops after one generation,
and a child with one known parent gets none.

The rule lives in the branch-colour pass and the spouse-card emission of `computeColumnLayout`
(`lib/tree/layout/columnEngine.ts`).

## Consequences

- Supersedes ADR 0032's "child-bearing partners" wording; its one-generation rule is unchanged.
- A childless marriage uses up a slot in the five-colour rotation, so a nearby family's colours
  can shift by one compared with before.
- Colour, shape and marriage number still describe the same thing. Change them together.
