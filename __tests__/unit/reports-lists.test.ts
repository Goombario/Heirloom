import { describe, it, expect } from 'vitest';
import { birthdayCalendar, surnameCounts } from '@/lib/reports/lists';

// Invented people for the printed lists (#482).
const person = (Id: number, LastName: string | null, BirthDate: string | null, extra: { DeathDate?: string; IsDeceased?: number } = {}) => ({
  Id, FirstName: `P${Id}`, LastName, BirthDate, DeathDate: extra.DeathDate ?? null, IsDeceased: extra.IsDeceased ?? null,
});

describe('birthdayCalendar', () => {
  const people = [
    person(1, 'Arbor', '1960-03-15'),
    person(2, 'Arbor', '1962-03-02', { IsDeceased: 0 }),
    person(3, 'Bracken', '1890-03-01'),
    person(4, 'Bracken', '1970-07-04', { DeathDate: '2001' }),
    person(5, 'Dovetail', 'ABT 1965'),
    person(6, 'Dovetail', '1966-11'),
  ];
  const families = [
    { Id: 10, Partner1Id: 1, Partner2Id: 2, MarriageDate: '1985-06-20' },
    { Id: 11, Partner1Id: 3, Partner2Id: 4, MarriageDate: '1990-06-01' },
    { Id: 12, Partner1Id: 5, Partner2Id: 6, MarriageDate: '1992-01-09', EndedReason: 'Divorce' },
  ];

  it('lists whole-date birthdays of people who may be living, by month and day', () => {
    const months = birthdayCalendar(people, families, 2026);
    expect(months.map((m) => m.month)).toEqual([3, 6]);
    expect(months[0].rows.map((r) => [r.day, r.personIds])).toEqual([[2, [2]], [15, [1]]]);
  });

  it('lists anniversaries only when both partners may be living and the family has not ended', () => {
    const june = birthdayCalendar(people, families, 2026).find((m) => m.month === 6)!;
    expect(june.rows).toEqual([{ day: 20, kind: 'anniversary', personIds: [1, 2], familyId: 10, year: 1985 }]);
  });
});

describe('surnameCounts', () => {
  it('counts surnames A to Z, case folded, with the span of birth years, blank last', () => {
    const rows = surnameCounts([
      person(1, 'Bracken', '1916'),
      person(2, 'bracken', 'ABT 1890'),
      person(3, 'Arbor', null),
      person(4, null, '1950'),
      person(5, 'Bracken', '1921-04-02'),
    ]);
    expect(rows).toEqual([
      { surname: 'Arbor', count: 1, from: null, to: null },
      { surname: 'Bracken', count: 3, from: 1890, to: 1921 },
      { surname: '', count: 1, from: 1950, to: 1950 },
    ]);
  });
});
