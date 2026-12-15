'use client';

import { FACT_TABLES } from '@/lib/db/fact-tables';
import { compareSortableYears, sortableYear } from '@/lib/date-utils';
import type { PersonReportData } from './useReportData';
import type { ReportPrefs } from './useReportPrefs';
import { NoteList, ReportLabel, ReportPhoto, SourceList, SourceNotes, Sup, type ReportFormat } from './reportKit';
import { childLinkWord, familyKindWord, variantTypeWord } from './reportWords';

interface Fact { label: string; text: string; cite: number[]; year: number | null; order: number }

/**
 * Person summary (#482): every fact on record in date order, the other names, the
 * parents, each partnership with its children, then notes and sources.
 */
export function PersonSummary({ data, prefs, f, treeId }: { data: PersonReportData; prefs: ReportPrefs; f: ReportFormat; treeId: number | null }) {
  const { t } = f;
  const notes = new SourceNotes(prefs.sources, t('untitled_source'));
  const p = data.person;
  const cites = data.citations;

  // The name heads the page, so its sources come first.
  const nameCite = notes.cite([...(cites[`${FACT_TABLES.PERSON_NAME}:${p.Id}`] ?? []), ...(cites[`${FACT_TABLES.PEOPLE}:${p.Id}`] ?? [])]);

  // Birth first and death after the events before it; undated events keep their place at the end.
  const facts: (Omit<Fact, 'cite'> & { key: string })[] = [];
  if (p.BirthDate || p.BirthPlace) facts.push({ label: t('born'), text: f.event(p.BirthDate, p.BirthPlace), year: -Infinity, order: 0, key: `${FACT_TABLES.PERSON_BIRTH}:${p.Id}` });
  (p.events ?? []).forEach((e, i) => {
    facts.push({ label: f.personEventLabel(e.Type), text: f.event(e.Date, e.Place, e.Description) || t('recorded'), year: sortableYear(e.Date), order: 1 + i, key: `${FACT_TABLES.EVENTS}:${e.Id}` });
  });
  if (p.DeathDate || p.DeathPlace || p.DeathCause) {
    facts.push({ label: t('died'), text: f.event(p.DeathDate, p.DeathPlace, p.DeathCause), year: sortableYear(p.DeathDate), order: 10_000, key: `${FACT_TABLES.PERSON_DEATH}:${p.Id}` });
  }
  const sorted = [...facts].sort((a, b) => {
    if (a.year === -Infinity || b.year === -Infinity) return a.year === -Infinity ? -1 : 1;
    if (a.year == null || b.year == null) return a.year == null && b.year == null ? a.order - b.order : a.year == null ? 1 : -1;
    return a.year - b.year || a.order - b.order;
  });
  const factRows: Fact[] = sorted.map((x) => ({ ...x, cite: notes.cite(cites[x.key]) }));

  const variants = data.variants.map((v) => ({
    id: v.Id,
    type: variantTypeWord(v.Type, t),
    name: v.Name,
    dates: [f.date(v.FromDate), f.date(v.ToDate)].some(Boolean) ? `${f.date(v.FromDate) || '?'} – ${f.date(v.ToDate) || '?'}` : '',
    cite: notes.cite(cites[`${FACT_TABLES.NAME_VARIANT}:${v.Id}`]),
  }));

  const parents = (p.parents ?? []).map((r) => ({
    key: r.family.Id,
    father: r.father ? f.name(r.father) : null,
    mother: r.mother ? f.name(r.mother) : null,
    link: childLinkWord(r.partner1Relationship, r.partner2Relationship, t),
  }));

  const partnerships = [...(p.spouses ?? [])]
    .sort((a, b) => compareSortableYears(a.family.MarriageDate, b.family.MarriageDate))
    .map((s) => ({
      key: s.family.Id,
      partner: s.person ? f.name(s.person) : t('unknown'),
      kind: familyKindWord(s.family.Type, t),
      when: f.event(s.family.MarriageDate, s.family.MarriagePlace),
      cite: notes.cite([...(data.familyCitations.get(s.family.Id)?.[`${FACT_TABLES.FAMILY_MARRIAGE}:${s.family.Id}`] ?? []), ...(data.familyCitations.get(s.family.Id)?.[`${FACT_TABLES.FAMILIES}:${s.family.Id}`] ?? [])]),
      children: [...s.children].sort((a, b) => compareSortableYears(a.BirthDate, b.BirthDate)).map((c) => ({
        id: c.Id,
        name: f.name(c),
        years: [f.date(c.BirthDate), f.date(c.DeathDate)].some(Boolean) ? `${f.date(c.BirthDate) || '?'} – ${f.date(c.DeathDate) || ''}`.trim() : '',
      })),
    }));

  return (
    <>
      <div className="report-person-head">
        {prefs.photos && <ReportPhoto mediaId={data.photos.get(p.Id)} treeId={treeId} name={f.name(p)} />}
        <div>
          <div className="report-name report-name-lg">{f.name(p)}<Sup n={nameCite} /></div>
          {p.Sex && <div className="report-muted">{p.Sex === 'M' ? t('sex_male') : p.Sex === 'F' ? t('sex_female') : t('sex_other')}</div>}
        </div>
      </div>

      <section className="report-section">
        <ReportLabel as="h2">{t('facts')}</ReportLabel>
        {factRows.length === 0 ? <p className="report-muted">{t('no_facts')}</p> : (
          <dl className="report-facts report-facts-wide">
            {factRows.map((r, i) => <div key={i}><dt>{r.label}</dt><dd>{r.text}<Sup n={r.cite} /></dd></div>)}
          </dl>
        )}
      </section>

      {variants.length > 0 && (
        <section className="report-section">
          <ReportLabel as="h2">{t('other_names')}</ReportLabel>
          <dl className="report-facts report-facts-wide">
            {variants.map((v) => <div key={v.id}><dt>{v.type}</dt><dd>{v.name}{v.dates && <span className="report-muted"> · {v.dates}</span>}<Sup n={v.cite} /></dd></div>)}
          </dl>
        </section>
      )}

      {parents.length > 0 && (
        <section className="report-section">
          <ReportLabel as="h2">{t('parents')}</ReportLabel>
          <dl className="report-facts report-facts-wide">
            {parents.map((r) => (
              <div key={r.key}>
                <dt>{r.link ? t('parents_link', { link: r.link }) : t('parents')}</dt>
                <dd>{[r.father, r.mother].filter(Boolean).join(t('and_sep')) || t('unknown')}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {partnerships.length > 0 && (
        <section className="report-section">
          <ReportLabel as="h2">{t('families')}</ReportLabel>
          {partnerships.map((s) => (
            <div key={s.key} className="report-family">
              <div><strong>{s.partner}</strong><span className="report-muted"> · {s.kind}{s.when && ` ${s.when}`}</span><Sup n={s.cite} /></div>
              {s.children.length > 0 && (
                <ol className="report-children">
                  {s.children.map((c) => <li key={c.id}>{c.name}{c.years && <span className="report-muted"> · {c.years}</span>}</li>)}
                </ol>
              )}
            </div>
          ))}
        </section>
      )}

      {prefs.notes && <NoteList notes={data.notes} />}
      <SourceList notes={notes} />
    </>
  );
}
