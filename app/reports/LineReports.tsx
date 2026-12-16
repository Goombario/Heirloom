'use client';

import { Fragment } from 'react';
import { FACT_TABLES } from '@/lib/db/fact-tables';
import { ahnentafel, register, type RegisterEntry } from '@/lib/reports/numbering';
import type { TreeNode } from '@/app/components/tree/types';
import { marriageKey } from '@/app/tree/usePedigreeFacts';
import type { LineReportData } from './useReportData';
import type { ReportPrefs } from './useReportPrefs';
import { ReportPhoto, SourceList, SourceNotes, Sup, type ReportFormat } from './reportKit';
import { generationHeading, lineLinkWord } from './reportWords';

type Ctx = { data: LineReportData; prefs: ReportPrefs; f: ReportFormat; notes: SourceNotes; treeId: number | null };

/** A person's name from their record, surnames as the options say; the tree's own name when the list lacks them. */
const nameOf = (ctx: Ctx, node: { id: number; name: string }) => ctx.f.name(ctx.data.people.get(node.id), node.name);
const givenOf = (ctx: Ctx, node: { id: number; name: string }) => ctx.f.given(ctx.data.people.get(node.id), node.name.split(' ')[0]);

/** "Born …. Married …. Died …." with source numbers after each. */
function Vitals({ ctx, id, partnerId, lead = '' }: { ctx: Ctx; id: number; partnerId?: number | null; lead?: string }) {
  const { f, data, notes } = ctx;
  const p = data.people.get(id);
  const cites = data.citations.get(id) ?? {};
  const married = partnerId != null ? data.marriages.get(marriageKey(id, partnerId)) : undefined;
  const parts = [
    p && (p.BirthDate || p.BirthPlace) ? { text: f.t('line_born', { text: f.event(p.BirthDate, p.BirthPlace) }), cite: notes.cite(cites[`${FACT_TABLES.PERSON_BIRTH}:${id}`]) } : null,
    married && (married.date || married.place) ? { text: f.t('line_married', { text: f.event(married.date, married.place) }), cite: [] } : null,
    p && (p.DeathDate || p.DeathPlace) ? { text: f.t('line_died', { text: f.event(p.DeathDate, p.DeathPlace) }), cite: notes.cite(cites[`${FACT_TABLES.PERSON_DEATH}:${id}`]) } : null,
  ].filter((x): x is { text: string; cite: number[] } => x != null);
  if (parts.length === 0) return null;
  return <span className="report-vitals">{lead}{parts.map((x, i) => <Fragment key={i}>{i > 0 && ' '}{x.text}<Sup n={x.cite} /></Fragment>)}</span>;
}

function PersonNotes({ ctx, id }: { ctx: Ctx; id: number }) {
  if (!ctx.prefs.notes) return null;
  const list = (ctx.data.notes.get(id) ?? []).filter((n) => n.Text.trim());
  if (list.length === 0) return null;
  return <>{list.map((n) => <p key={n.Id} className="report-note report-indent">{n.Text.trim()}</p>)}</>;
}

function GenerationHeading({ generation, direction, f }: { generation: number; direction: 'up' | 'down'; f: ReportFormat }) {
  const h = generationHeading(generation, direction, f.t);
  return <h2 className="report-generation">{h.title}{h.sub && <span className="report-muted"> · {h.sub}</span>}</h2>;
}

/**
 * Ancestors report (#482): ahnentafel numbers, generation by generation, each
 * person with birth, marriage (on the father's line, as a pedigree shows it) and death.
 */
export function AncestorsReport({ data, prefs, f, treeId }: { data: LineReportData; prefs: ReportPrefs; f: ReportFormat; treeId: number | null }) {
  const notes = new SourceNotes(prefs.sources, f.t('untitled_source'));
  const ctx: Ctx = { data, prefs, f, notes, treeId };
  const entries = ahnentafel(data.root, prefs.generations);
  const byN = new Map(entries.map((e) => [e.n, e]));
  const generations = [...new Set(entries.map((e) => e.generation))];
  // Rendered here, in order, so the source numbers run down the page.
  const blocks = generations.map((g) => ({
    g,
    rows: entries.filter((e) => e.generation === g).map((e) => {
      const partner = e.n > 1 && e.n % 2 === 0 ? byN.get(e.n + 1)?.node.id : null;
      const link = lineLinkWord(e.link, f.t);
      return (
        <li key={e.n} className="report-entry">
          <span className="report-num">{e.n}.</span>
          <div className="report-entry-body">
            {prefs.photos && !e.repeatOf && <ReportPhoto mediaId={data.people.get(e.node.id)?.PrimaryMediaId} treeId={treeId} name={nameOf(ctx, e.node)} size="sm" />}
            <div>
              <strong>{nameOf(ctx, e.node)}</strong>
              {link && <span className="report-muted"> ({link})</span>}
              {e.repeatOf ? <span className="report-muted"> {f.t('see_number', { n: e.repeatOf })}</span> : <Vitals ctx={ctx} id={e.node.id} partnerId={partner} lead=". " />}
              {!e.repeatOf && <PersonNotes ctx={ctx} id={e.node.id} />}
            </div>
          </div>
        </li>
      );
    }),
  }));
  return (
    <>
      {blocks.map((b) => (
        <section key={b.g} className="report-section">
          <GenerationHeading generation={b.g} direction="up" f={f} />
          <ol className="report-entries">{b.rows}</ol>
        </section>
      ))}
      <SourceList notes={notes} />
    </>
  );
}

/** "Flint² BRACKEN (Aster¹)": the name with its generation, then the line back in given names. */
function RegisterName({ ctx, entry }: { ctx: Ctx; entry: RegisterEntry }) {
  const p = ctx.data.people.get(entry.node.id);
  const given = givenOf(ctx, entry.node);
  const surname = p ? ctx.f.name({ LastName: p.LastName, SurnamePrefix: p.SurnamePrefix }, '') : '';
  const line = entry.line.map((n, i) => ({ name: givenOf(ctx, n), g: entry.generation - 1 - i }));
  return (
    <>
      <strong>{given}<sup className="report-sup">{entry.generation}</sup>{surname && ` ${surname}`}</strong>
      {line.length > 0 && (
        <span> ({line.map((x, i) => <Fragment key={i}>{i > 0 && ', '}{x.name}<sup className="report-sup">{x.g}</sup></Fragment>)})</span>
      )}
    </>
  );
}

/**
 * Descendants report (#482), register style with NGSQ numbers: each descendant with
 * children of their own gets a paragraph, their partnerships, and each couple's
 * children in roman numerals, "+" marking those carried on to a later generation.
 */
export function DescendantsReport({ data, prefs, f, treeId }: { data: LineReportData; prefs: ReportPrefs; f: ReportFormat; treeId: number | null }) {
  const notes = new SourceNotes(prefs.sources, f.t('untitled_source'));
  const ctx: Ctx = { data, prefs, f, notes, treeId };
  const entries = register(data.root, prefs.generations);
  const generations = [...new Set(entries.map((e) => e.generation))];
  const child = (c: TreeNode) => {
    const link = lineLinkWord(c.childLink, f.t);
    return <>{nameOf(ctx, c)}{link && <span className="report-muted"> ({link})</span>}</>;
  };
  const blocks = generations.map((g) => ({
    g,
    rows: entries.filter((e) => e.generation === g).map((e) => (
      <article key={e.n} className="report-entry report-register">
        <span className="report-num">{e.n}.</span>
        <div className="report-entry-body">
          {prefs.photos && <ReportPhoto mediaId={data.people.get(e.node.id)?.PrimaryMediaId} treeId={treeId} name={nameOf(ctx, e.node)} size="sm" />}
          <div>
            <p className="report-para"><RegisterName ctx={ctx} entry={e} /><Vitals ctx={ctx} id={e.node.id} lead=". " /></p>
            <PersonNotes ctx={ctx} id={e.node.id} />
            {e.families.map((fam, i) => (
              <div key={i} className="report-family">
                {fam.spouse && (
                  <p className="report-para">
                    {f.t('partnered_with', { name: nameOf(ctx, fam.spouse) })}
                    {' '}<Vitals ctx={ctx} id={fam.spouse.id} partnerId={e.node.id} />
                  </p>
                )}
                {fam.children.length > 0 && (
                  <>
                    <p className="report-para report-muted">
                      {fam.spouse
                        ? f.t('children_of_two', { a: givenOf(ctx, e.node), b: givenOf(ctx, fam.spouse) })
                        : f.t('children_of_one', { a: givenOf(ctx, e.node) })}
                    </p>
                    <ul className="report-kids">
                      {fam.children.map((c) => (
                        <li key={c.n}>
                          <span className="report-plus">{c.continued ? '+' : ''}</span>
                          <span className="report-kid-n">{c.n}</span>
                          <span className="report-kid-r">{c.roman}.</span>
                          <span>
                            {child(c.node)}
                            {c.repeatOf
                              ? <span className="report-muted"> {f.t('see_number', { n: c.repeatOf })}</span>
                              : <Vitals ctx={ctx} id={c.node.id} lead=". " />}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      </article>
    )),
  }));
  return (
    <>
      {blocks.map((b) => (
        <section key={b.g} className="report-section">
          <GenerationHeading generation={b.g} direction="down" f={f} />
          {b.rows}
        </section>
      ))}
      <SourceList notes={notes} />
    </>
  );
}
