'use client';

import { birthdayCalendar, surnameCounts } from '@/lib/reports/lists';
import type { ListReportData } from './useReportData';
import type { ReportFormat } from './reportKit';

/**
 * Birthdays and anniversaries (#482): by month, the people who may still be living
 * and the couples who may both be, with the year it happened.
 */
export function BirthdaysReport({ data, f }: { data: ListReportData; f: ReportFormat }) {
  const { t } = f;
  const months = birthdayCalendar(data.people, data.families, new Date().getFullYear());
  const byId = new Map(data.people.map((p) => [p.Id, p]));
  const monthName = new Intl.DateTimeFormat(f.language, { month: 'long', timeZone: 'UTC' });
  if (months.length === 0) return <p className="report-muted">{t('no_birthdays')}</p>;
  return (
    <>
      {months.map((m) => (
        <section key={m.month} className="report-section report-keep">
          <h2 className="report-generation">{capitalise(monthName.format(new Date(Date.UTC(2000, m.month - 1, 1))), f.language)}</h2>
          <table className="report-table report-table-plain">
            <tbody>
              {m.rows.map((r, i) => (
                <tr key={i}>
                  <td className="report-day">{r.day}</td>
                  <td><strong>{r.personIds.map((id) => f.name(byId.get(id))).join(t('and_sep'))}</strong></td>
                  <td className="report-muted">{r.kind === 'birthday' ? t('birthday_born', { year: r.year }) : t('anniversary_married', { year: r.year })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </>
  );
}

const capitalise = (s: string, locale: string) => s.charAt(0).toLocaleUpperCase(locale) + s.slice(1);

/** Surnames (#482): every surname A to Z with how many people carry it and their birth years. */
export function SurnamesReport({ data, f }: { data: ListReportData; f: ReportFormat }) {
  const { t } = f;
  const rows = surnameCounts(data.people);
  if (rows.length === 0) return <p className="report-muted">{t('no_people')}</p>;
  return (
    <table className="report-table">
      <thead><tr><th>{t('surname')}</th><th className="report-num-col">{t('people_count')}</th><th>{t('birth_years')}</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.surname || '—'}>
            <td><strong>{r.surname ? f.name({ LastName: r.surname }, r.surname).trim() : t('no_surname')}</strong></td>
            <td className="report-num-col">{r.count}</td>
            <td>{r.from == null ? '' : r.from === r.to ? String(r.from) : `${r.from} – ${r.to}`}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
