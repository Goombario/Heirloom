# 0064 — A source or family merge is one revertible change

**Date:** 2026-12-16 · **Context:** #489 · **Status:** Proposed · **Area:** sources / families / audit

Two copies of one source (usually from two imports) or two families for one couple could only be
deleted, and the citations, children and events on the deleted one went with it. The decisions on
#489 (2026-12-16) and its locked mockup settle what a merge does. It follows the person merge
(ADR 0052) and reuses its undo log.

## Decision

1. **One record is kept, the other moves onto it and is removed.** The reader picks the record to
   keep; for each field that differs the kept value is the default unless it is blank. A source's
   repository and call number move as one choice; a family's marriage date and place move as one.
   The value not kept is dropped, not saved as a note; the audit entry still shows it.
2. **A source merge moves citations, photo links and note links.** A citation from the other source
   on the same fact with the same page, and no detail or photo of its own beyond the kept one's,
   becomes one with the kept citation instead of a second copy.
3. **A family merge needs the same partners, or one partner missing.** One partner missing fills the
   empty slot. Partners in swapped slots are matched by person, and each child's relationship to
   each partner follows its partner. A child in both families keeps one link; where the two links
   say different things the reader picks one. Family events, marriage citations, photos and notes
   move; identical citations become one. A child who is a partner of the other family blocks the
   merge.
4. **Remarried couples are two families on purpose.** The app only offers a family merge (the card
   on the family page and the offer after a person merge) when both families have the same two
   partners and neither family ended in a divorce, annulment or separation. A family with a partner
   missing is only listed in the manual picker. A manual merge where a family ended shows a warning
   first. There is no list of likely duplicate families and no "not duplicates" dismissal yet
   (dismissal needs a table: #501).
5. **Likely duplicate sources are computed, not stored.** Library › Sources shows "Likely
   duplicates": the same title (ignoring case, accents and punctuation) with authors that don't
   conflict, or the same author and year where one title's words are part of the other's.
6. **A merge needs edit permission**, like a person or place merge.
7. **One audit entry holds the undo log.** The entry is a `source` or `family` update with
   `summary.kind = 'source_merge'` or `'family_merge'`; the undo log has the same shape as ADR 0052
   (the shared code is `lib/db/queries/merge-undo.ts`), with its own fixed list of tables.
8. **Revert is exact.** Reverting first reverts, newest first, every later audit entry on the kept
   record or on a row that points at it, then plays the undo log backwards. It leaves a
   `source_merge_revert` / `family_merge_revert` trail entry, which can't itself be reverted.

## Consequences

- No schema change: the undo log lives in the audit entry's `Changes`, and the audit entity check
  already allows `source` and `family`. So this can ship in a patch release (ADR 0057).
- Two families for a remarried couple stay two families; nothing links them yet.
