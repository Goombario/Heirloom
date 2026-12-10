// Pin a zone west of UTC before any Date is built: ExcelJS hands date cells
// over at UTC midnight, and local getters would read them a day early (#877).
process.env.TZ = 'America/Toronto';

import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import { parseSpreadsheet } from '@/lib/spreadsheet/parser';
import { generateSpreadsheetTemplate } from '@/lib/spreadsheet/template';

async function workbookWithRow(cells: ExcelJS.CellValue[]): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet('People');
    sheet.addRow(['RowID', 'FirstName', 'LastName', 'BirthDate', 'Notes']);
    sheet.addRow(cells);
    return Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer);
}

describe('spreadsheet cell values (#877)', () => {
    it('runs west of UTC', () => {
        expect(new Date(Date.UTC(1950, 0, 1)).getDate()).toBe(31);
    });

    it('reads a date cell as the calendar day Excel shows', async () => {
        const buf = await workbookWithRow([1, 'Ann', 'Lee', new Date(Date.UTC(1950, 0, 1))]);
        const { people } = await parseSpreadsheet(buf);
        expect(people[0].BirthDate).toBe('1950-01-01');
    });

    it('reads a formula cell as its result', async () => {
        const buf = await workbookWithRow([
            { formula: '1+0', result: 1 },
            { formula: 'PROPER("ann")', result: 'Ann' },
            'Lee',
            { formula: 'DATE(1950,1,1)', result: new Date(Date.UTC(1950, 0, 1)) },
        ]);
        const { people } = await parseSpreadsheet(buf);
        expect(people).toHaveLength(1);
        expect(people[0]).toMatchObject({ rowId: 1, FirstName: 'Ann', BirthDate: '1950-01-01' });
    });

    it('reads a hyperlink cell as its text', async () => {
        const buf = await workbookWithRow([1, { text: 'Ann', hyperlink: 'https://example.org/ann' }, 'Lee']);
        const { people } = await parseSpreadsheet(buf);
        expect(people[0].FirstName).toBe('Ann');
    });

    it('reports an error cell instead of importing it', async () => {
        const buf = await workbookWithRow([1, 'Ann', 'Lee', null, { error: '#N/A' }]);
        await expect(parseSpreadsheet(buf)).rejects.toThrow(/People cell E2: the cell shows the Excel error #N\/A/);
    });

    it('reports an error formula result', async () => {
        const buf = await workbookWithRow([1, { formula: 'VLOOKUP(1,A:A,9)', result: { error: '#REF!' } }, 'Lee']);
        await expect(parseSpreadsheet(buf)).rejects.toThrow(/People cell B2: the cell shows the Excel error #REF!/);
    });

    it('reads a rich-text cell as its plain text (#431)', async () => {
        const buf = await workbookWithRow([1, { richText: [{ text: 'An' }, { text: 'n', font: { bold: true } }] }, 'Lee']);
        const { people } = await parseSpreadsheet(buf);
        expect(people[0].FirstName).toBe('Ann');
    });

    it('reads a number typed as text, and keeps reading past a blank row (#431)', async () => {
        const wb = new ExcelJS.Workbook();
        const sheet = wb.addWorksheet('People');
        sheet.addRow(['RowID', 'FirstName', 'LastName', 'BirthDate']);
        sheet.addRow([' 1 ', 'Ann', 'Lee']);
        sheet.addRow([]);
        sheet.addRow([3, 'Bo', 'Lee', 'not a date']);
        const buf = Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer);
        // The bad date names its real sheet row, so the blank row still counts.
        await expect(parseSpreadsheet(buf)).rejects.toThrow(/People row 4, BirthDate: "not a date"/);
        sheet.getCell('D4').value = null;
        const { people } = await parseSpreadsheet(Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer));
        expect(people.map((p) => p.rowId)).toEqual([1, 3]);
    });

    it('reports an error cell on a sheet whose name needs escaping, and only in a column it reads (#431)', async () => {
        const wb = new ExcelJS.Workbook();
        wb.addWorksheet('Notes & <draft>').getCell('A1').value = { error: '#DIV/0!' };
        const sheet = wb.addWorksheet('People');
        sheet.addRow(['RowID', 'FirstName', 'Unused']);
        sheet.addRow([1, 'Ann', { error: '#NAME?' }]);
        sheet.addRow([2, { error: '#DIV/0!' }]);
        const buf = Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer);
        const err = await parseSpreadsheet(buf).catch((e: Error) => e);
        expect(String(err)).toMatch(/contains 1 error:/);
        expect(String(err)).toMatch(/People cell B3: the cell shows the Excel error #DIV\/0!/);
    });

    it('reads our own template, with its example rows and dropdown columns (#431)', async () => {
        const parsed = await parseSpreadsheet(Buffer.from(await generateSpreadsheetTemplate()));
        expect(parsed.people.map((p) => [p.rowId, p.FirstName, p.Sex, p.BirthDate, p.IsDeceased])).toEqual([
            [1, 'John', 'M', '1950-03-12', 0], [2, 'Jane', 'F', '1952-07-04', 0],
            [3, 'Billy', 'M', '1975-01-15', 0], [4, 'Sarah', 'F', '1978-09-22', 0],
        ]);
        expect(parsed.families.length).toBeGreaterThan(0);
        expect(parsed.children.length).toBeGreaterThan(0);
    });

    it('refuses a repeated header instead of reading its last column (#867)', async () => {
        const wb = new ExcelJS.Workbook();
        const sheet = wb.addWorksheet('People');
        sheet.addRow(['RowID', 'FirstName', 'LastName', 'FirstName']);
        sheet.addRow([1, 'Ann', 'Lee', 'Oops']);
        const buf = Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer);
        await expect(parseSpreadsheet(buf)).rejects.toThrow(/People sheet: the column "FirstName" appears more than once/);
    });
});
