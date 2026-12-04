import { describe, it, expect } from 'vitest';
import { htmlNoteToText, isGedcom7, normalizeGedcom7Lines } from '@/lib/gedcom/gedcom7';
import { GEDCOM_IMPORT_EXTENSIONS, isGedcomArchiveName } from '@/lib/gedcom/zip-bundle';

// GEDCOM 7 read support (#419): a 7.0 file's lines are rewritten into the 5.5.1
// shapes the parser reads, and what has no 5.5.1 home is counted.

const HEAD7 = ['0 HEAD', '1 GEDC', '2 VERS 7.0'];
const norm = (...body: string[]) => {
    const { lines, detailsDropped } = normalizeGedcom7Lines([...HEAD7, ...body, '0 TRLR']);
    return { lines: lines.slice(HEAD7.length, -1), detailsDropped };
};

describe('isGedcom7', () => {
    it('reads the version from HEAD.GEDC.VERS only', () => {
        expect(isGedcom7(HEAD7)).toBe(true);
        expect(isGedcom7(['0 HEAD', '1 GEDC', '2 VERS 7.0.14'])).toBe(true);
        expect(isGedcom7(['0 HEAD', '1 GEDC', '2 VERS 5.5.1', '2 FORM LINEAGE-LINKED'])).toBe(false);
        // A VERS outside GEDC (the writer's own version) is not the GEDCOM version.
        expect(isGedcom7(['0 HEAD', '1 SOUR App', '2 VERS 7.2', '1 GEDC', '2 VERS 5.5.1'])).toBe(false);
        expect(isGedcom7(['0 HEAD', '0 @I1@ INDI', '1 GEDC', '2 VERS 7.0'])).toBe(false);
    });
});

describe('normalizeGedcom7Lines', () => {
    it('leaves a 5.5.1 file alone, whatever tags it holds', () => {
        const lines = ['0 HEAD', '1 GEDC', '2 VERS 5.5.1', '0 @N1@ SNOTE x', '0 TRLR'];
        expect(normalizeGedcom7Lines(lines)).toEqual({ lines, detailsDropped: 0 });
    });

    it('turns shared notes and pointers to them into NOTE records and pointers', () => {
        expect(norm('0 @N1@ SNOTE Shared', '1 CONT more', '0 @I1@ INDI', '1 SNOTE @N1@', '1 BIRT', '2 SNOTE @N1@').lines).toEqual(
            ['0 @N1@ NOTE Shared', '1 CONT more', '0 @I1@ INDI', '1 NOTE @N1@', '1 BIRT', '2 NOTE @N1@'],
        );
    });

    it('reads an HTML note as plain text, and drops its MIME and language', () => {
        expect(norm('0 @N1@ SNOTE <p>One &amp; <i>two</i></p>', '1 CONT <p>Three<br>four</p>', '1 MIME text/html', '1 LANG en').lines).toEqual(
            ['0 @N1@ NOTE One & two', '1 CONT', '1 CONT Three', '1 CONT four'],
        );
        expect(norm('0 @I1@ INDI', '1 NOTE a &lt;b&gt; &#233;', '2 MIME text/plain').lines).toEqual(['0 @I1@ INDI', '1 NOTE a &lt;b&gt; &#233;']);
    });

    it('counts a translation of a note, which has no home', () => {
        const out = norm('0 @N1@ SNOTE Hello', '1 TRAN Bonjour', '2 LANG fr', '0 @I1@ INDI', '1 NOTE Hi', '2 TRAN Salut', '3 LANG fr');
        expect(out.lines).toEqual(['0 @N1@ NOTE Hello', '0 @I1@ INDI', '1 NOTE Hi']);
        expect(out.detailsDropped).toBe(2);
    });

    it('keeps a date phrase as a 5.5.1 phrase, an INT date, or beside a qualified date', () => {
        const out = norm(
            '0 @I1@ INDI',
            '1 BIRT', '2 DATE', '3 PHRASE in the (great) frost',
            '1 DEAT', '2 DATE 3 MAR 1900', '3 PHRASE Shrove Tuesday', '2 PLAC Kyiv',
            '1 RESI', '2 DATE BET 1900 AND 1910', '3 PHRASE the Kyiv years',
            '1 BURI', '2 DATE ABT 1950',
        );
        expect(out.lines).toEqual([
            '0 @I1@ INDI',
            '1 BIRT', '2 DATE (in the great frost)',
            '1 DEAT', '2 DATE INT 3 MAR 1900 (Shrove Tuesday)', '2 PLAC Kyiv',
            '1 RESI', '2 DATE BET 1900 AND 1910', '2 _PHRASE the Kyiv years',
            '1 BURI', '2 DATE ABT 1950',
        ]);
        expect(out.detailsDropped).toBe(0);
    });

    it('does not read a qualifier as a month', () => {
        expect(norm('0 @I1@ INDI', '1 BIRT', '2 DATE ABT 1900', '3 PHRASE c. 1900').lines).toContain('2 _PHRASE c. 1900');
        expect(norm('0 @I1@ INDI', '1 BIRT', '2 DATE MAR 1900', '3 PHRASE spring').lines).toContain('2 DATE INT MAR 1900 (spring)');
    });

    it('counts a phrase beside a qualified date deeper than an event', () => {
        const out = norm('0 @I1@ INDI', '1 BIRT', '2 SOUR @S1@', '3 DATA', '4 DATE AFT 1900', '5 PHRASE after the census');
        expect(out.lines).toEqual(['0 @I1@ INDI', '1 BIRT', '2 SOUR @S1@', '3 DATA', '4 DATE AFT 1900']);
        expect(out.detailsDropped).toBe(1);
    });

    it('turns a name translation into a later NAME, which imports as a name variant', () => {
        expect(norm(
            '0 @I1@ INDI',
            '1 NAME Anna /Petrova/', '2 GIVN Anna', '2 TRAN Анна /Петрова/', '3 LANG ru', '3 GIVN Анна', '2 SURN Petrova',
            '1 NAME Anna /Ivanova/', '2 TYPE MARRIED',
            '1 SEX F',
        ).lines).toEqual([
            '0 @I1@ INDI',
            '1 NAME Anna /Petrova/', '2 GIVN Anna', '2 SURN Petrova', '1 NAME Анна /Петрова/',
            '1 NAME Anna /Ivanova/', '2 TYPE MARRIED',
            '1 SEX F',
        ]);
    });

    it('drops @VOID@ pointers, and counts one that carried something', () => {
        const out = norm('0 @F1@ FAM', '1 HUSB @VOID@', '1 WIFE @VOID@', '2 PHRASE Unknown wife', '1 CHIL @VOID@', '0 @I1@ INDI', '1 ASSO @VOID@', '2 PHRASE Mr Stockdale', '2 ROLE FRIEND');
        expect(out.lines).toEqual(['0 @F1@ FAM', '0 @I1@ INDI']);
        expect(out.detailsDropped).toBe(2);
    });

    it('reads a relative media FILE as a path, and leaves a URL alone', () => {
        expect(norm('0 @O1@ OBJE', '1 FILE media/my%20photo%231.jpg', '2 FORM image/jpeg').lines).toEqual(
            ['0 @O1@ OBJE', '1 FILE media/my photo#1.jpg', '2 FORM image/jpeg'],
        );
        expect(norm('0 @O1@ OBJE', '1 FILE https://example.com/a%20b.jpg').lines).toEqual(['0 @O1@ OBJE', '1 FILE https://example.com/a%20b.jpg']);
        expect(norm('0 @O1@ OBJE', '1 FILE media/100%.jpg').lines).toEqual(['0 @O1@ OBJE', '1 FILE media/100%.jpg']);
        // A decoded line break would forge a line in an export.
        expect(norm('0 @O1@ OBJE', '1 FILE a%0A0%20@I9@%20INDI.jpg').lines).toEqual(['0 @O1@ OBJE', '1 FILE a%0A0%20@I9@%20INDI.jpg']);
    });
});

describe('normalizeGedcom7Lines on hostile input', () => {
    it('reads HTML text that spells a pointer as text', () => {
        expect(norm('0 @I1@ INDI', '1 NOTE &#64;I1&#64;', '2 MIME text/html').lines).toEqual(['0 @I1@ INDI', '1 NOTE  @I1@']);
    });

    it('walks a file nested thousands of levels deep without recursion', () => {
        const deep = Array.from({ length: 20_000 }, (_, k) => `${k + 1} ${k % 2 ? 'NOTE x' : 'DATE ABT 1900'}`);
        const out = norm('0 @I1@ INDI', ...deep);
        expect(out.lines).toHaveLength(20_001);
    });
});

describe('htmlNoteToText', () => {
    it('keeps the text and its line breaks', () => {
        expect(htmlNoteToText('<p>A <b>bold</b> start</p><p>Then&nbsp;more &#x263A;</p>')).toBe('A bold start\n\nThen more ☺');
    });

    it('leaves no tag, even a nested one, but keeps text written with entities', () => {
        expect(htmlNoteToText('a<scr<b>ipt>alert(1)</script>b &lt;i&gt;')).toBe('aalert(1)b <i>');
    });

    it('never leaves a CR or other control character in the text', () => {
        expect(htmlNoteToText('a&#13;0 @I9@ INDI&#13;&#10;b&#0;&#7;c')).toBe('a\n0 @I9@ INDI\nb&#0; c');
    });
});

describe('isGedcomArchiveName', () => {
    it('opens a GEDZIP the way it opens a backup zip', () => {
        expect(isGedcomArchiveName('family.GDZ')).toBe(true);
        expect(isGedcomArchiveName('backup.zip')).toBe(true);
        expect(isGedcomArchiveName('family.ged')).toBe(false);
        expect(GEDCOM_IMPORT_EXTENSIONS).toContain('.gdz');
    });
});
