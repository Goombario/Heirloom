# Import formats other than GEDCOM 5.5.1 (2026-12-04)

Exploration for #46. Heirloom imports a GEDCOM 5.5.1 `.ged`, its own `.zip` bundle (a `.ged` plus `cases.json`, `media.json`, `sources.json`, `places.json` and photos), and a spreadsheet (`.xlsx`, shipped with the import and export redesign). This page checks the remaining candidates and gives each a **keep**, **later** or **no** call. Nothing here is built.

## Summary

| Format | What it adds over a 5.5.1 export | Who emits it | Effort | Call |
|---|---|---|---|---|
| GEDCOM 7 (`.ged`, `.gdz`) | Little; mostly the same model with new spellings | Family Historian 7, Reunion 14, MacFamilyTree 11, Ancestris 12, Ahnenblatt 5, My Family Tree, Aldfaer; FamilySearch's old export | Small: fill gaps in the existing parser | **Keep** (read only) |
| Gramps XML (`.gramps`, `.gpkg`) | Shared events with roles, tags, dated place hierarchy, attributes on sources, media and events | Gramps only | Medium for a translator; large if we store what makes it worth it | **Later** |
| GEDCOM X | Nothing a user can hand us as a file | FamilySearch, through its API | Large, and gated by FamilySearch approval | **No** |
| Direct from sites | Nothing beyond their GEDCOM download | Ancestry, MyHeritage, Geni, FamilySearch | Large per site, with terms to meet | **No** (document the GEDCOM route instead) |
| CSV / spreadsheet | — | — | Done | Shipped |

## How a new importer fits the pipeline

The GEDCOM import (`lib/services/gedcom.ts`, `importGedcomService`) takes `.ged` text, parses it with `parseGedcom` and runs the whole pipeline on that result: the preview and import report, overwrite and merge with lineage (#629), sidecars, media matching and recovery, place promotion and the PGlite batching on the static build. The spreadsheet import is a separate, much smaller path with its own duplicate check and no merge lineage or media.

There is no format-neutral intermediate shape today, and building one would mean reworking a 3,600-line service. The cheaper route is **GEDCOM as the intermediate**: a new format is translated in the browser into a `.ged` (plus sidecars where the `.ged` can't carry something, as `places.json` already does for the place hierarchy) and handed to the existing import. Every format then gets the report, merge and media handling for free. Its limit is that anything neither GEDCOM nor a sidecar can carry is lost, so a translator is only worth it where the source format's extra data has a home.

Doing the translation in the browser also suits every build. The hosted import already asks the browser to unzip first, the static and desktop builds run the import in the page anyway, and the server never has to parse XML (no XML parser in Node, and no XXE surface).

## GEDCOM 7

**What it holds.** The same individual, family, source, repository and media records as 5.5.1, with changes: UTF-8 only, no `CONC`, shared notes as `SNOTE` records, `PHRASE` under dates and enumerations, `TRAN` translations of names, places and notes, `EXID` and `UID` identifiers, `NO` for "this event did not happen", `@VOID@` pointers, `SCHMA` for documented extension tags, MIME types for media `FORM`, and `.gdz` (GEDZIP), a zip with `gedcom.ged` at its root and media at relative paths.

**Who emits it.** As of October 2026 ([Treeily's list](https://treeily.com/guides/which-programs-support-gedcom-7)): Family Historian 7, Reunion 14, MacFamilyTree 11, Ancestris 12, Ahnenblatt 5, My Family Tree 11 and Aldfaer 11 write it; Family Historian, Reunion, Ahnenblatt and My Family Tree also write `.gdz`. Gramps 6 and RootsMagic read some of it but write 5.5.1. Family Tree Maker and Legacy have no documented support. FamilySearch's own download was a GEDCOM 7 file of up to eight generations, without photos; that page now sends users to third-party apps instead ([FamilySearch](https://familysearch.org/innovate/export)). Ancestry and MyHeritage read 7 but write 5.5.1.

**How far our parser is.** A hand-written 7.0 file with each of the constructs above imports today without an error. What happens to each:

| Construct | Today |
|---|---|
| `HEAD.GEDC.VERS 7.0`, no `CHAR`, no `CONC` | Fine |
| Names, sex, dates, places, `FORM`, citations with `PAGE` and `QUAY` | Imported |
| `FAMC.PEDI ADOPTED`, family `MARR` | Imported |
| `OBJE.FILE.FORM image/jpeg` | Imported (format kept as the MIME type) |
| `0 @N1@ SNOTE` record | **Silently dropped.** Not counted as a custom record (no underscore) nor as an unattached note, so the report says nothing |
| `1 SNOTE @N1@` on a person | Kept as a raw passthrough line, so the person shows no note, and a 5.5.1 export re-emits a pointer to a record it no longer has |
| `DATE … / PHRASE …` under an event | **Silently dropped** (the date itself imports) |
| `NAME.TRAN` | Kept raw on the name, not a name variant |
| `UID`, `EXID`, `NO`, `ASSO.ROLE`, `CREA` | Kept raw and re-exported |
| `.gdz` | Not offered: the file picker takes `.ged` and `.zip`. The layout fits the zip import as it is (exactly one `.ged`, media at relative paths) |

So the gap is small: map `SNOTE` records onto notes (the parser already resolves `NOTE` records the same way), keep `PHRASE` (into the date's raw lines, or as the date text when the date is only a phrase), turn `NAME.TRAN` into name variants, count anything else it drops, and accept `.gdz` as a zip. Not tested: `@VOID@` pointers (likely counted as dangling), and a real vendor `.gdz`.

**Done in #419.** Before parsing, a file whose header says `VERS 7…` is rewritten into 5.5.1 shapes (`lib/gedcom/gedcom7.ts`): `SNOTE` records and pointers become `NOTE` ones (an HTML note becomes plain text); a date phrase alone becomes a `(phrase)` date, a phrase with a plain date becomes `INT date (phrase)`, and a phrase beside a qualified date or range is kept in the event's passthrough as `2 _PHRASE`; each `NAME.TRAN` becomes a later `1 NAME`, so it imports as a name variant (its `LANG` has no home and goes); `@VOID@` pointers are dropped, as is a relative media `FILE`'s percent-encoding. What still has no home (a note's `TRAN`, whatever sat under a void pointer, a phrase beside a qualified date deeper than an event) is counted in the import report. `.gdz` opens as a zip. `PLAC.TRAN` is still counted with the other unmodelled place lines.

**Export.** Every reader that takes 7 also takes 5.5.1, and the apps people move to (Ancestry, MyHeritage, Gramps, RootsMagic, Family Tree Maker) write and prefer 5.5.1. A 7.0 export buys nothing yet. Revisit if a major app drops 5.5.1 import.

**Call: keep, read only.** A cheap, high-value fix: the silent `SNOTE` loss is real data loss for anyone coming from Family Historian or Reunion. One follow-up issue, no schema change. This doesn't change the GEDCOM 5.5.1 stance for export, so no ADR is needed.

## Gramps XML

**What it holds.** `.gramps` is gzipped XML; `.gpkg` is a tar.gz of that XML plus the media files. It is Gramps' native backup, so it keeps what Gramps keeps: events as shared objects with each participant's role (Primary, Witness, Godparent, …), citations as their own objects with a confidence level (0–4), places as a dated hierarchy with types and alternative names, multiple dated names, tags on any object, attributes on people, families, events, sources and media, person-to-person associations, media regions, and typed notes.

**What its GEDCOM export loses.** By default only events where the person has the Primary role are written, so witnesses and other roles on shared events are lost ([Gramps forum](https://gramps.discourse.group/t/gedcom-export-of-shared-events/1119); the "GEDCOM Extensions" add-on writes witnesses on family events). Attributes on sources, media and events have no GEDCOM equivalent ([Gramps forum](https://gramps.discourse.group/t/understanding-data-loss-when-exporting-from-gramps-to-gedcom/3886)). Tags aren't written. The place hierarchy is flattened to comma-separated names, which our place promotion re-derives as a guess. Citation confidence survives as `QUAY`, and alternate names as extra `NAME` lines; we already import both.

**What we can store.** Of the extra data, Heirloom already stores a place hierarchy (`Places.ParentId`, ADR 0037 and `places.json`), citation confidence and roles (`Citation.Quay`, `Citation.Role`) and dated name variants. It has no home for shared events with several participants and roles (an event belongs to one person or one family), tags on people, or attributes on sources, media and events. Those are exactly what makes the native file worth more than its GEDCOM.

**Effort.** A translator from Gramps XML to `.ged` plus `places.json` is medium: an XML walk in the browser (`DecompressionStream('gzip')` and `DOMParser` are built in; `.gpkg` also needs a small tar reader), mapping handles to xrefs. It would bring the true place hierarchy and nothing else of note. Keeping roles and tags needs schema work and an ADR first.

**Call: later.** Gramps users get most of their data through Gramps' own GEDCOM export today, and the importer was tested against several Gramps exports in the October 2026 interop run. Revisit if shared events with roles (witnesses) or tags come into the schema for their own reasons; then a Gramps translator becomes the way to fill them.

## GEDCOM X

**What it holds.** FamilySearch's data model, as JSON or XML: persons, relationships, sources, with a rich evidence model. A zip-based GEDCOM X file format exists on paper, but no desktop app we know of writes it, so a user has nothing to hand us.

**Who emits it.** The FamilySearch API. Production access needs a developer account, an app key, acceptance into FamilySearch's Compatible Solution Program and a compatibility review, and FamilySearch says solutions "that simply copy data out of FamilySearch" may not be approved ([App approval considerations](https://developers.familysearch.org/main/docs/app-approval-considerations), [Getting started](https://developers.familysearch.org/main/docs/getting-started)). A self-hosted, open-source app would also need one approved key per install, or a key shipped in public code.

**Call: no.** No files exist in the wild and the API isn't open to a read-only importer. FamilySearch users can get a GEDCOM out through one of its listed partner apps.

## Direct from sites

| Site | What a user can download | Notes |
|---|---|---|
| Ancestry | GEDCOM 5.5.1 inside a zip, no photos | Since November 2022 the file records where each photo is stored on Ancestry ([Ancestry help](https://help-redir.ancestry.com/hc/en-ca/articles/53933352542867-Uploading-and-Downloading-Trees)). No public tree API |
| MyHeritage | GEDCOM 5.5.1 | Already in the interop corpus. No public tree API for this use |
| Geni | GEDCOM | Owned by MyHeritage |
| FamilySearch | Nothing directly now; through partner apps | See GEDCOM X above |

None offers a richer download than GEDCOM, and every API either doesn't exist or needs a commercial partnership. Ancestry's zip holds one `.ged`, so it already fits the zip import; its photos can't come along.

**Call: no.** A help page on getting a GEDCOM out of each site would serve these users better than any integration.

## Static build, desktop and size limits

- The `.ged` cap (100 MB, `lib/import-limits.ts`) applies to a translated `.ged` too. A gzipped `.gramps` inflates roughly tenfold, so a translator needs an inflated cap, as `.xlsx` has (`MAX_SPREADSHEET_INFLATED_BYTES`).
- `.gdz` goes through the existing capped unzip (`lib/zip-capped.ts`), so it inherits the zip-bomb and path checks.
- `DecompressionStream` and `DOMParser` exist in the browsers we support and in the desktop webviews. A streaming XML reader would only matter for Gramps files of several hundred thousand people; a translator can start with `DOMParser`.

## Follow-ups

- GEDCOM 7 read support: `SNOTE` records, `PHRASE`, `NAME.TRAN`, count what is still dropped, accept `.gdz`: #419 (1.4.0).
- Gramps XML: no issue now; revisit with shared events or tags.
- A help page on downloading a GEDCOM from Ancestry, MyHeritage, Geni and FamilySearch: optional.
