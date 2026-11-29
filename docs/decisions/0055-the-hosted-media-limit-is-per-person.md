# 0055 — The hosted media limit is per person, set by an admin

**Date:** 2026-11-29 · **Context:** #292, #288 · **Status:** Proposed · **Area:** media / hosting

The hosted server limited media per tree: `MEDIA_TREE_QUOTA_BYTES` (100 MB by default) for each
tree, changed only by editing the variable and redeploying. Someone who owned five trees could use
the limit five times over, and an admin had no way to give one person more room. The maintainer
decided #292 on 2026-11-28 (option U1, a limit per person only) and locked the #288 Storage tab to
match: one row per person, no tree names.

## Decision

1. **One media limit per person, across every tree they own.** An upload to a shared tree counts
   against the tree's owner, as the Members storage column (#70) already totalled it. There is no
   per-tree limit any more.
2. **The limit that applies is the person's own, else none, else the default.** An admin can give a
   person their own limit or no limit; everyone else gets the default.
3. **The default starts at 500 MB, and an admin can change it without a redeploy.**
   `MEDIA_TREE_QUOTA_BYTES`, the old per-tree setting, now seeds the starting per-person default
   (unset: 500 MB, the old 100 MB times five). Once an admin saves a default on the Storage tab, the
   saved value wins and the variable is no longer read for it.
4. **Where it is stored: the hosted membership tables, outside `SCHEMA_VERSION`.** A person's limit
   is two columns on `"Members"`: `"MediaLimitBytes"` (BIGINT, NULL for the default) and
   `"MediaUnlimited"`. The saved default is the `"MembershipMeta"` key `media_default_limit_bytes`.
   The static build and DESKTOP_MODE never create these tables (ADR 0029) and have no quota; the
   quota reads check the tables exist first and fall back to the starting default without them.
5. **Lowering a limit deletes nothing.** It only stops new uploads until the person is under it, and
   the dialog says so before Save. A future ownership transfer that leaves the new owner over their
   limit goes ahead; only later uploads are blocked.
6. **The upload check takes a per-owner lock.** Inside the upload's transaction, after the tree row
   lock, `pg_advisory_xact_lock` on the owner serialises the check, so two uploads to two of one
   person's trees can't both pass on the old total.
7. **The error names the owner and this tree only**, never their other trees: "Mara Linden has used
   all 500 MB of media space on this server, so this photo can't be added to Linden family. Ask Mara
   or a server admin to make room." The owner sees "You have used all…".
8. **Admins see per-person totals and a tree count, never tree names or sizes,** so the privacy
   page sentence ("admins can see how much media storage each member's trees use, but not what is in
   them") stays as it is. Every limit change and default change is an Admin log line
   (`limit_changed`, `default_limit_changed`) whose `"Detail"` JSON keeps what it was changed from
   and to.

## Consequences

- A person who owned several trees under the old per-tree limit may now be over the per-person
  default. Nothing is removed; their next upload says they're full until an admin raises their
  limit or they free space.
- The Library's storage card shows the owner's total against the owner's limit, labelled as the
  owner's space, since that is what an upload to the tree is checked against.
- Only media is counted. Record size (people, events, notes) is not measured or limited.
