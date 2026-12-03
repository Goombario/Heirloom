import { describe, test, expect } from 'vitest';
import { personCardModel, fitCompactName, fitZoomedOutCompactName } from '@/app/components/tree/personCardModel';

describe('personCardModel', () => {
  test('short names pass through unchanged', () => {
    expect(personCardModel({ name: 'Jane Doe' }).displayName).toBe('Jane Doe');
  });

  test('abbreviates middle names to initials when long', () => {
    expect(personCardModel({ name: 'Osric Lionel Fairweather' }).displayName)
      .toBe('Osric L. Fairweather');
  });

  test('a long nickname name leads with the nickname and drops the first name', () => {
    expect(personCardModel({ name: 'Edmund "Ned" Ashby David Thornbury' }).displayName)
      .toBe('"Ned" A. D. Thornbury');
  });

  test('initials come from first + last word (quotes stripped)', () => {
    expect(personCardModel({ name: 'Osric Lionel Fairweather' }).initials).toBe('OF');
    expect(personCardModel({ name: 'Madonna' }).initials).toBe('M');
  });

  test('status maps living / deceased / unknown', () => {
    expect(personCardModel({ name: 'X', isDeceased: false }).status).toBe('living');
    expect(personCardModel({ name: 'X', isDeceased: true }).status).toBe('deceased');
    expect(personCardModel({ name: 'X', isDeceased: null }).status).toBe('unknown');
    expect(personCardModel({ name: 'X' }).status).toBe('unknown');
  });

  test('age hides for an unknown status at 70 or more', () => {
    expect(personCardModel({ name: 'X', isDeceased: null, age: 70 }).age).toBeNull();
    expect(personCardModel({ name: 'X', isDeceased: null, age: 69 }).age).toBe('69');
    expect(personCardModel({ name: 'X', isDeceased: true, age: 90 }).age).toBe('90');
    expect(personCardModel({ name: 'X', isDeceased: false, age: '6mo' }).age).toBe('6mo');
    expect(personCardModel({ name: 'X', isDeceased: false }).age).toBeNull();
  });
});

// #379: the Vertical compact card's name. A fixed-pitch stand-in font (each
// letter 0.6em wide) keeps the arithmetic readable.
describe('fitCompactName', () => {
  const measure = (text: string, size: number) => text.length * size * 0.6;
  const WIDTH = 82;

  test('a name whose longest word fits is set at 13px as is', () => {
    // "Pemberton" = 9 letters = 70.2px at 13px.
    expect(fitCompactName('Walter Pemberton', WIDTH, measure)).toEqual({ fontSize: 13, text: 'Walter Pemberton' });
  });

  test('a slightly long word shrinks the name just enough, in quarter pixels', () => {
    // An 11-letter word is 85.8px at 13px: 13 * 82 / 85.8 = 12.42, floored to 12.25.
    const fit = fitCompactName('Ann Montgomery1', WIDTH, measure);
    expect(fit).toEqual({ fontSize: 12.25, text: 'Ann Montgomery1' });
    expect(measure('Montgomery1', fit.fontSize)).toBeLessThanOrEqual(WIDTH);
  });

  test('down to 11px and no further', () => {
    // 12 letters: 93.6px at 13px, 13 * 82 / 93.6 = 11.39, floored to 11.25.
    expect(fitCompactName('Ann Featherstone', WIDTH, measure).fontSize).toBe(11.25);
  });

  test('a word too long even at 11px is set at 12px with a soft hyphen where it fits', () => {
    // At 12px a letter is 7.2px, so the longest piece that fits with its hyphen
    // is 10 letters: "Feathersto-" is 79.2px, "Featherston-" 86.4px.
    const fit = fitCompactName('Bartholomew Featherstonehaugh', WIDTH, measure);
    expect(fit.fontSize).toBe(12);
    expect(fit.text).toBe('Bartholomew Feathersto\u00ADnehaugh');
  });

  test('a very long word breaks more than once, every piece fitting', () => {
    const fit = fitCompactName('Wolfeschlegelsteinhausenbergerdorff', WIDTH, measure);
    const pieces = fit.text.split('\u00AD');
    expect(pieces.length).toBeGreaterThan(2);
    expect(pieces.join('')).toBe('Wolfeschlegelsteinhausenbergerdorff');
    for (const p of pieces.slice(0, -1)) expect(measure(`${p}-`, 12)).toBeLessThanOrEqual(WIDTH);
    expect(measure(pieces[pieces.length - 1], 12)).toBeLessThanOrEqual(WIDTH);
  });

  test('words that fit are never hyphenated', () => {
    const fit = fitCompactName('Bartholomew Featherstonehaugh', WIDTH, measure);
    expect(fit.text.startsWith('Bartholomew ')).toBe(true);
  });

  test('a name that would take three lines shrinks to fit two', () => {
    // At 13px "Jo Pemberton" (12 letters) is 93.6px, so it would run to three
    // lines; at 11.25px it is 81px and the name takes two.
    expect(fitCompactName('Jo Pemberton Smith', WIDTH, measure)).toEqual({ fontSize: 11.25, text: 'Jo Pemberton Smith' });
  });

  test('when even 11px can\'t make two lines, it stays 13px on three', () => {
    expect(fitCompactName('Pemberton Ashworth Smith', WIDTH, measure)).toEqual({ fontSize: 13, text: 'Pemberton Ashworth Smith' });
  });

  test('a hard hyphen is a break: each part only has to fit', () => {
    // "Fenwick-Ellery" is 109px at 13px, but "Fenwick-" and "Ellery" each fit.
    expect(fitCompactName('Mina Fenwick-Ellery', WIDTH, measure)).toEqual({ fontSize: 13, text: 'Mina Fenwick-Ellery' });
  });
});

describe('fitZoomedOutCompactName', () => {
  const measure = (text: string, size: number) => text.length * size * 0.6;
  const WIDTH = 82;

  test('grows the name up to 16px when it fits', () => {
    // "Rose" (4) / "Kettering" (9): 9 * 16 * 0.6 = 86.4 > 82, so 15px (81).
    expect(fitZoomedOutCompactName('Rose Kettering', WIDTH, measure)).toEqual({ fontSize: 15, text: 'Rose Kettering' });
  });

  test('a long word shrinks it, and one too long for 10px is hyphenated, never cut', () => {
    const fit = fitZoomedOutCompactName('Konstantin Rostropovich', WIDTH, measure);
    expect(measure('Rostropovich', fit.fontSize)).toBeLessThanOrEqual(WIDTH);
    const long = fitZoomedOutCompactName('Wolfeschlegelsteinhausenbergerdorff', WIDTH, measure);
    expect(long.text).toContain('\u00AD');
    for (const p of long.text.split('\u00AD').slice(0, -1)) expect(measure(`${p}-`, long.fontSize)).toBeLessThanOrEqual(WIDTH);
  });
});

