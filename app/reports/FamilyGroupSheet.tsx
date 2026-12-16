'use client';

import { FACT_TABLES } from '@/lib/db/fact-tables';
import type { PersonWithRelations } from '@/lib/db/schema';
import { compareSortableYears } from '@/lib/date-utils';
import type { FamilyReportData } from './useReportData';
import type { ReportPrefs } from './useReportPrefs';
import { NoteList, ReportLabel, ReportPhoto, SourceList, SourceNotes, Sup, type CitationMap, type ReportFormat } from './reportKit';
import { childLinkWord, familyKindWord, sexLetter } from './reportWords';

interface Row { label: string; text: string; cite: number[] }

/**
 * The family group sheet (#482), on the NGS/NARA layout locked on the canvas: both
 * partners side by side with birth, christening, death, burial, occupation, parents
 * and other partners; the marriage and the family's events; the children in birth
 * order with sex, birth, death and whom they married; then notes and sources.
 */
export function FamilyGroupSheet({ data, prefs, f, treeId }: { data: FamilyReportData; prefs: ReportPrefs; f: ReportFormat; treeId: number | null }) {
  const { t } = f;
  const notes = new SourceNotes(prefs.sources, t('untitled_source'));
  const { detail } = data;

  const partnerRows = (p: PersonWithRelations | null, cites: CitationMap): Row[] => {
    if (!p) return [];
    const events = [...(p.events ?? [])].sort((a, b) => compareSortableYears(a.Date, b.Date));
    const first = (...types: string[]) => events.find((e) => types.includes(e.Type));
    const evRow = (label: string, ev: ReturnType<typeof first>): Row => ({
      label, text: ev ? f.event(ev.Date, ev.Place) || t('recorded') : '', cite: ev ? notes.cite(cites[`${FACT_TABLES.EVENTS}:${ev.Id}`]) : [],
    });
    const occupations = events.filter((e) => e.Type === 'OCCU');
    const parents = p.parents?.[0];
    const others = (p.spouses ?? []).filter((s) => s.family.Id !== detail.family.Id && s.person);
    return [
      { label: t('born'), text: f.event(p.BirthDate, p.BirthPlace), cite: notes.cite(cites[`${FACT_TABLES.PERSON_BIRTH}:${p.Id}`]) },
      evRow(t('christened'), first('CHR', 'BAPM')),
      { label: t('died'), text: f.event(p.DeathDate, p.DeathPlace), cite: notes.cite(cites[`${FACT_TABLES.PERSON_DEATH}:${p.Id}`]) },
      evRow(t('buried'), first('BURI')),
      {
        label: t('occupation'),
        text: occupations.map((o) => (o.Description ?? '').trim() || t('occupation_recorded', { date: f.date(o.Date) || '?' })).join('; '),
        cite: occupations.flatMap((o) => notes.cite(cites[`${FACT_TABLES.EVENTS}:${o.Id}`])),
      },
      { label: t('father'), text: parents?.father ? f.name(parents.father) : '', cite: [] },
      { label: t('mother'), text: parents?.mother ? f.name(parents.mother) : '', cite: [] },
      { label: t('other_partners'), text: others.length > 0 ? others.map((s) => f.name(s.person)).join('; ') : t('none'), cite: [] },
    ];
  };

  // Built in reading order, so the source numbers run down the page.
  const columns = data.partners.map((p, i) => ({ person: p, rows: partnerRows(p, data.partnerCitations[i]) }));
  const fam = detail.family;
  const marriage = {
    label: familyKindWord(fam.Type, t),
    text: f.event(fam.MarriageDate, fam.MarriagePlace),
    // The whole-family record's citations print with the marriage, as the family page shows them.
    cite: notes.cite([...(data.familyCitations[`${FACT_TABLES.FAMILY_MARRIAGE}:${fam.Id}`] ?? []), ...(data.familyCitations[`${FACT_TABLES.FAMILIES}:${fam.Id}`] ?? [])]),
  };
  const famEvents = [...(detail.events ?? [])]
    .filter((e) => e.Type !== 'MARR')
    .sort((a, b) => compareSortableYears(a.Date, b.Date))
    .map((e) => ({ label: f.familyEventLabel(e.Type), text: f.event(e.Date, e.Place, e.Description), cite: notes.cite(data.familyCitations[`${FACT_TABLES.EVENTS}:${e.Id}`]) }));
  const children = [...(detail.children ?? [])]
    .sort((a, b) => compareSortableYears(a.BirthDate, b.BirthDate))
    .map((c, i) => {
      const own = data.children.get(c.Id);
      const spouses = (own?.spouses ?? []).filter((s) => s.person).map((s) => f.name(s.person));
      const link = childLinkWord(c.Partner1Relationship, c.Partner2Relationship, t);
      return {
        n: i + 1,
        id: c.Id,
        sex: sexLetter(c.Sex, t),
        name: f.name(c),
        link,
        born: f.event(c.BirthDate, c.BirthPlace),
        died: f.date(c.DeathDate),
        married: spouses.join('; '),
      };
    });

  return (
    <>
      <div className="report-partners">
        {columns.map(({ person, rows }, i) => (
          <section key={i} className="report-partner">
            <ReportLabel>{t('partner')}</ReportLabel>
            <div className="report-partner-head">
              {prefs.photos && <ReportPhoto mediaId={person ? data.photos.get(person.Id) : null} treeId={treeId} name={f.name(person)} size="sm" />}
              <div className="report-name">{person ? f.name(person) : t('unknown')}</div>
            </div>
            {person && (
              <dl className="report-facts">
                {rows.map((r) => (
                  <div key={r.label}>
                    <dt>{r.label}</dt>
                    <dd>{r.text || '—'}<Sup n={r.cite} /></dd>
                  </div>
                ))}
              </dl>
            )}
          </section>
        ))}
      </div>

      <div className="report-band">
        <div>{marriage.label}{marriage.text && ` ${marriage.text}`}<Sup n={marriage.cite} /></div>
        {famEvents.map((e, i) => <div key={i}>{e.label}{e.text && ` ${e.text}`}<Sup n={e.cite} /></div>)}
      </div>

      <section className="report-section">
        <ReportLabel as="h2">{t('children_in_order')}</ReportLabel>
        {children.length === 0 ? <p className="report-muted">{t('no_children')}</p> : (
          <table className="report-table">
            <thead>
              <tr><th>#</th><th>{t('sex')}</th><th>{t('name')}</th><th>{t('born')}</th><th>{t('died')}</th><th>{t('married')}</th></tr>
            </thead>
            <tbody>
              {children.map((c) => (
                <tr key={c.id}>
                  <td>{c.n}</td>
                  <td>{c.sex}</td>
                  <td><strong>{c.name}</strong>{c.link && <span className="report-muted"> ({c.link})</span>}</td>
                  <td>{c.born}</td>
                  <td>{c.died}</td>
                  <td>{c.married}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {prefs.notes && <NoteList notes={data.notes} />}
      <SourceList notes={notes} />
    </>
  );
}
