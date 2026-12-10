import readXlsxFile from 'read-excel-file/universal-single-thread';
import JSZip from 'jszip';
import { MAX_SPREADSHEET_COLUMNS, MAX_SPREADSHEET_INFLATED_BYTES, MAX_SPREADSHEET_ROWS, capInMegabytes } from '../import-limits';
import { zipInflatesWithin } from '../zip-capped';
import { ValidationError, normalizeNameOrNull, validatePerson } from '../validation';
import { parseUserDateInput } from '../date-utils';

/**
 * Normalises a raw date cell value using the shared parseUserDateInput utility.
 * Accepts YYYY, YYYY-MM, YYYY-MM-DD, slash formats (MM/DD/YYYY), and text
 * month names. Returns null for empty values. Pushes a human-readable error
 * into `errors` when the value is present but cannot be parsed.
 */
function normalizeDate(
    raw: string | null,
    fieldName: string,
    sheetName: string,
    rowNumber: number,
    errors: string[],
    slashOrder: 'MDY' | 'DMY' = 'MDY'
): string | null {
    if (!raw) return null;
    const normalized = parseUserDateInput(raw, slashOrder);
    if (normalized === null) {
        errors.push(
            `${sheetName} row ${rowNumber}, ${fieldName}: "${raw}" is not a recognised date. ` +
            `Use Year-Month-Day format: YYYY-MM-DD (e.g. "1950-03-15"), YYYY-MM (e.g. "1950-03"), or just YYYY (e.g. "1950").`
        );
        return null; // format error already recorded above; null prevents cascading errors in validatePerson
    }
    return normalized;
}

export interface ParsedSpreadsheetPerson {
    rowId: number;
    FirstName: string | null;
    LastName: string | null;
    Sex: string | null;
    BirthDate: string | null;
    BirthPlace: string | null;
    DeathDate: string | null;
    DeathPlace: string | null;
    IsDeceased: number | null;
    Notes: string | null;
}

export interface ParsedSpreadsheetFamily {
    familyId: number;
    husbandRowId: number | null;
    wifeRowId: number | null;
    MarriageDate: string | null;
    MarriagePlace: string | null;
}

export interface ParsedSpreadsheetChild {
    familyId: number;
    childRowId: number;
}

export interface ParsedSpreadsheet {
    people: ParsedSpreadsheetPerson[];
    families: ParsedSpreadsheetFamily[];
    children: ParsedSpreadsheetChild[];
}

// ── Cell value helpers ────────────────────────────────────────────────────────

type CellValue = string | number | boolean | Date | null;

/**
 * One sheet as read-excel-file gives it: a grid from A1, with a formula's cached
 * result, a hyperlink's text and rich text's plain text as the cell value (#877).
 * read-excel-file reads an Excel error cell as empty, so `errors` holds those
 * from our own scan of the sheet XML, by address.
 */
interface SheetGrid {
    name: string;
    rows: CellValue[][];
    errors: Map<string, string>;
}

/** A cell's column letters: 1 → A, 27 → AA. */
function columnName(col: number): string {
    let name = '';
    for (let n = col; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
    return name;
}

/** Reads a cell's shown value; an Excel error cell reads as null and is reported into `errors`. */
function readCell(sheet: SheetGrid, rowNumber: number, col: number, errors?: string[]): CellValue {
    const address = `${columnName(col)}${rowNumber}`;
    const error = sheet.errors.get(address);
    if (error !== undefined) {
        errors?.push(
            `${sheet.name} cell ${address}: the cell shows the Excel error ${error}. ` +
            `Fix or clear it, then import again.`
        );
        return null;
    }
    return sheet.rows[rowNumber - 1]?.[col - 1] ?? null;
}

function cellString(sheet: SheetGrid, rowNumber: number, col: number, errors?: string[]): string | null {
    const v = readCell(sheet, rowNumber, col, errors);
    if (v === null) return null;
    // Date cells come as a Date at UTC midnight; local getters would move them
    // a day earlier west of UTC (#877).
    if (v instanceof Date) {
        const y = v.getUTCFullYear();
        const m = String(v.getUTCMonth() + 1).padStart(2, '0');
        const d = String(v.getUTCDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }
    return String(v).trim() || null;
}

function cellNumber(sheet: SheetGrid, rowNumber: number, col: number, errors?: string[]): number | null {
    const v = readCell(sheet, rowNumber, col, errors);
    if (v === null || v === '' || v instanceof Date) return null;
    const n = typeof v === 'number' ? v : Number(String(v).trim());
    return isNaN(n) ? null : n;
}

function buildHeaderIndex(sheet: SheetGrid): Map<string, number> {
    const map = new Map<string, number>();
    const width = sheet.rows[0]?.length ?? 0;
    for (let col = 1; col <= width; col++) {
        const text = cellString(sheet, 1, col)?.trim();
        if (!text) continue;
        // A repeated header used to read only its last column, silently (#867).
        if (map.has(text)) {
            throw new ValidationError(`${sheet.name} sheet: the column "${text}" appears more than once.`);
        }
        map.set(text, col);
    }
    return map;
}

/** Each data row's 1-based sheet row number, after the header. */
function dataRows(sheet: SheetGrid): number[] {
    return Array.from({ length: Math.max(0, sheet.rows.length - 1) }, (_, i) => i + 2);
}

function requireHeader(headers: Map<string, number>, name: string, sheet: string): number {
    const col = headers.get(name);
    if (col === undefined) {
        throw new ValidationError(`"${sheet}" sheet is missing required column: ${name}`);
    }
    return col;
}

function mapIsDeceased(raw: string | null): number | null {
    if (!raw) return null;
    const lower = raw.toLowerCase();
    if (lower === 'yes') return 1;
    if (lower === 'no') return 0;
    return null; // "unknown" or anything else
}

function mapSex(raw: string | null): string | null {
    if (!raw) return null;
    const upper = raw.toUpperCase();
    if (upper === 'M' || upper === 'F') return upper;
    return null; // "unknown" or anything else
}

// ── Main parser ───────────────────────────────────────────────────────────────

const INVALID_WORKBOOK = 'The uploaded file is not a valid .xlsx workbook.';

/** The few XML entities a sheet name or error code can hold. */
function xmlText(s: string): string {
    return s.replace(/&(lt|gt|quot|apos|amp);/g, (_, e: string) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[e]!);
}

function attr(attrs: string, name: string): string | null {
    const m = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attrs);
    return m ? xmlText(m[1]) : null;
}

/** "AB12" → [row 12, column 28]; null for anything else. */
function cellAddress(ref: string): [number, number] | null {
    const m = /^([A-Z]{1,3})(\d+)$/.exec(ref);
    if (!m) return null;
    let col = 0;
    for (const ch of m[1]) col = col * 26 + ch.charCodeAt(0) - 64;
    return [Number(m[2]), col];
}

interface SheetScan {
    /** The last row with any cell, and the last column with a value. */
    lastRow: number;
    lastColumn: number;
    /** Excel error cells (`t="e"`), by address, with the error they show. */
    errors: Map<string, string>;
}

/**
 * One pass over a sheet's XML before read-excel-file reads it: its extent, so a
 * stray far-away cell is refused before the reader pads a grid out to it, and
 * its error cells, which the reader would read as empty.
 */
function scanSheetXml(xml: string): SheetScan {
    const scan: SheetScan = { lastRow: 0, lastColumn: 0, errors: new Map() };
    let row = 0;
    let col = 0;
    const tags = /<row\b([^>]*?)\/?>|<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    for (let m = tags.exec(xml); m; m = tags.exec(xml)) {
        if (m[1] !== undefined) {
            row = Number(attr(m[1], 'r')) || row + 1;
            col = 0;
            continue;
        }
        const at = cellAddress(attr(m[2], 'r') ?? '');
        [row, col] = at ?? [row, col + 1];
        scan.lastRow = Math.max(scan.lastRow, row);
        // A cell with only a style holds nothing, and the reader skips it.
        if (/<(?:v|is)\b/.test(m[3] ?? '')) scan.lastColumn = Math.max(scan.lastColumn, col);
        if (attr(m[2], 't') === 'e') {
            const value = /<v>([^<]*)<\/v>/.exec(m[3] ?? '');
            scan.errors.set(`${columnName(col)}${row}`, value ? xmlText(value[1]) : '#VALUE!');
        }
    }
    return scan;
}

/** Each sheet's name and its XML file in the zip, from the workbook and its relationships. */
async function sheetFiles(zip: JSZip): Promise<{ name: string; path: string }[]> {
    const workbook = await zip.file('xl/workbook.xml')?.async('string');
    const rels = await zip.file('xl/_rels/workbook.xml.rels')?.async('string');
    if (!workbook || !rels) throw new ValidationError(INVALID_WORKBOOK);
    const targets = new Map<string, string>();
    for (const m of rels.matchAll(/<Relationship\b([^>]*)\/?>/g)) {
        const id = attr(m[1], 'Id');
        const target = attr(m[1], 'Target');
        if (id && target) targets.set(id, target.startsWith('/') ? target.slice(1) : `xl/${target}`);
    }
    return [...workbook.matchAll(/<sheet\b([^>]*)\/?>/g)].flatMap((m) => {
        const name = attr(m[1], 'name');
        const path = targets.get(attr(m[1], 'r:id') ?? '');
        return name && path ? [{ name, path }] : [];
    });
}

/**
 * An `.xlsx` is a zip: refuse one that inflates past the cap before it is
 * unpacked into memory (#1222, audit L-8), or whose sheets reach past the row or
 * column cap. Returns each sheet's Excel error cells, by sheet name.
 */
async function checkWorkbook(buffer: Buffer): Promise<Map<string, Map<string, string>>> {
    let zip: JSZip;
    try {
        zip = await JSZip.loadAsync(buffer);
    } catch {
        throw new ValidationError(INVALID_WORKBOOK);
    }
    if (!(await zipInflatesWithin(zip, MAX_SPREADSHEET_INFLATED_BYTES))) {
        throw new ValidationError(
            `The spreadsheet is too large once unpacked. Its contents must be under ${capInMegabytes(MAX_SPREADSHEET_INFLATED_BYTES)} MB.`
        );
    }
    const errors = new Map<string, Map<string, string>>();
    for (const { name, path } of await sheetFiles(zip)) {
        const xml = await zip.file(path)?.async('string');
        if (xml === undefined) throw new ValidationError(INVALID_WORKBOOK);
        const scan = scanSheetXml(xml);
        // Bound the per-row work and the import that follows (#1222, audit L-8).
        if (scan.lastRow > MAX_SPREADSHEET_ROWS) {
            throw new ValidationError(
                `The "${name}" sheet has ${scan.lastRow} rows. A spreadsheet import takes at most ${MAX_SPREADSHEET_ROWS} rows per sheet.`
            );
        }
        if (scan.lastColumn > MAX_SPREADSHEET_COLUMNS) {
            throw new ValidationError(
                `The "${name}" sheet has something in column ${columnName(scan.lastColumn)}. A spreadsheet import reads at most ${MAX_SPREADSHEET_COLUMNS} columns (up to ${columnName(MAX_SPREADSHEET_COLUMNS)}); clear the cells past it.`
            );
        }
        errors.set(name, scan.errors);
    }
    return errors;
}

export async function parseSpreadsheet(buffer: Buffer, slashOrder: 'MDY' | 'DMY' = 'MDY'): Promise<ParsedSpreadsheet> {
    const cellErrors = await checkWorkbook(buffer);
    let sheets: SheetGrid[];
    try {
        sheets = (await readXlsxFile(buffer)).map(({ sheet, data }) => ({ name: sheet, rows: data, errors: cellErrors.get(sheet) ?? new Map() }));
    } catch {
        // A zip that isn't a readable workbook is bad input, not a server fault (#51, L-8).
        throw new ValidationError(INVALID_WORKBOOK);
    }
    const sheet = (name: string) => sheets.find((s) => s.name === name);

    const peopleSheet = sheet('People');
    if (!peopleSheet) {
        throw new ValidationError('The uploaded file is missing the required "People" sheet.');
    }

    const rowErrors: string[] = [];

    const people = parsePeopleSheet(peopleSheet, rowErrors, slashOrder);
    const peopleRowIds = new Set(people.map(p => p.rowId));

    const familiesSheet = sheet('Families');
    const families = familiesSheet ? parseFamiliesSheet(familiesSheet, peopleRowIds, rowErrors, slashOrder) : [];
    const familyIds = new Set(families.map(f => f.familyId));

    const childrenSheet = sheet('Children');
    const children = childrenSheet ? parseChildrenSheet(childrenSheet, familyIds, peopleRowIds, rowErrors) : [];

    // Logical date validation per person (death before birth, future dates, etc.)
    // Only runs after format validation so BirthDate/DeathDate are already normalised.
    for (const person of people) {
        const issues = validatePerson({ BirthDate: person.BirthDate, DeathDate: person.DeathDate });
        for (const issue of issues) {
            if (issue.type === 'error') {
                const name = [person.FirstName, person.LastName].filter(Boolean).join(' ') || `RowID ${person.rowId}`;
                rowErrors.push(`People (${name}): ${issue.message}.`);
            }
        }
    }

    if (rowErrors.length > 0) {
        throw new ValidationError(
            `The spreadsheet contains ${rowErrors.length} error${rowErrors.length > 1 ? 's' : ''}:\n\n` +
            rowErrors.join('\n')
        );
    }

    return { people, families, children };
}

function parsePeopleSheet(sheet: SheetGrid, rowErrors: string[], slashOrder: 'MDY' | 'DMY'): ParsedSpreadsheetPerson[] {
    const headers = buildHeaderIndex(sheet);

    const rowIdCol = requireHeader(headers, 'RowID', 'People');
    const firstNameCol = headers.get('FirstName') ?? null;
    const lastNameCol = headers.get('LastName') ?? null;
    const sexCol = headers.get('Sex') ?? null;
    const birthDateCol = headers.get('BirthDate') ?? null;
    const birthPlaceCol = headers.get('BirthPlace') ?? null;
    const deathDateCol = headers.get('DeathDate') ?? null;
    const deathPlaceCol = headers.get('DeathPlace') ?? null;
    const isDeceasedCol = headers.get('IsDeceased') ?? null;
    const notesCol = headers.get('Notes') ?? null;

    const people: ParsedSpreadsheetPerson[] = [];
    const seenRowIds = new Set<number>();

    for (const rowNumber of dataRows(sheet)) {
        const rowIdRaw = cellNumber(sheet, rowNumber, rowIdCol, rowErrors);
        if (rowIdRaw === null) continue; // skip empty rows

        if (!Number.isInteger(rowIdRaw) || rowIdRaw <= 0) {
            throw new ValidationError(
                `People sheet row ${rowNumber}: RowID must be a positive integer, got "${rowIdRaw}".`
            );
        }
        if (seenRowIds.has(rowIdRaw)) {
            throw new ValidationError(
                `People sheet: duplicate RowID ${rowIdRaw} found (rows must have unique IDs).`
            );
        }
        seenRowIds.add(rowIdRaw);

        const rawBirthDate = birthDateCol ? cellString(sheet, rowNumber, birthDateCol, rowErrors) : null;
        const rawDeathDate = deathDateCol ? cellString(sheet, rowNumber, deathDateCol, rowErrors) : null;

        people.push({
            rowId: rowIdRaw,
            FirstName: normalizeNameOrNull(firstNameCol ? cellString(sheet, rowNumber, firstNameCol, rowErrors) : null),
            LastName: normalizeNameOrNull(lastNameCol ? cellString(sheet, rowNumber, lastNameCol, rowErrors) : null),
            Sex: mapSex(sexCol ? cellString(sheet, rowNumber, sexCol, rowErrors) : null),
            BirthDate: normalizeDate(rawBirthDate, 'BirthDate', 'People', rowNumber, rowErrors, slashOrder),
            BirthPlace: normalizeNameOrNull(birthPlaceCol ? cellString(sheet, rowNumber, birthPlaceCol, rowErrors) : null),
            DeathDate: normalizeDate(rawDeathDate, 'DeathDate', 'People', rowNumber, rowErrors, slashOrder),
            DeathPlace: normalizeNameOrNull(deathPlaceCol ? cellString(sheet, rowNumber, deathPlaceCol, rowErrors) : null),
            IsDeceased: mapIsDeceased(isDeceasedCol ? cellString(sheet, rowNumber, isDeceasedCol, rowErrors) : null),
            Notes: notesCol ? cellString(sheet, rowNumber, notesCol, rowErrors) : null,
        });
    }

    return people;
}

function parseFamiliesSheet(
    sheet: SheetGrid,
    validPeopleRowIds: Set<number>,
    rowErrors: string[],
    slashOrder: 'MDY' | 'DMY'
): ParsedSpreadsheetFamily[] {
    const headers = buildHeaderIndex(sheet);

    const familyIdCol = requireHeader(headers, 'FamilyID', 'Families');
    const husbandCol = headers.get('HusbandRowID') ?? null;
    const wifeCol = headers.get('WifeRowID') ?? null;
    const marriageDateCol = headers.get('MarriageDate') ?? null;
    const marriagePlaceCol = headers.get('MarriagePlace') ?? null;

    const families: ParsedSpreadsheetFamily[] = [];
    const seenFamilyIds = new Set<number>();

    for (const rowNumber of dataRows(sheet)) {
        const familyIdRaw = cellNumber(sheet, rowNumber, familyIdCol, rowErrors);
        if (familyIdRaw === null) continue;

        if (!Number.isInteger(familyIdRaw) || familyIdRaw <= 0) {
            throw new ValidationError(
                `Families sheet row ${rowNumber}: FamilyID must be a positive integer.`
            );
        }
        if (seenFamilyIds.has(familyIdRaw)) {
            throw new ValidationError(
                `Families sheet: duplicate FamilyID ${familyIdRaw}.`
            );
        }
        seenFamilyIds.add(familyIdRaw);

        const husbandRowId = husbandCol ? cellNumber(sheet, rowNumber, husbandCol, rowErrors) : null;
        const wifeRowId = wifeCol ? cellNumber(sheet, rowNumber, wifeCol, rowErrors) : null;

        if (husbandRowId !== null && !validPeopleRowIds.has(husbandRowId)) {
            throw new ValidationError(
                `Families sheet row ${rowNumber}: HusbandRowID ${husbandRowId} does not match any RowID in the People sheet.`
            );
        }
        if (wifeRowId !== null && !validPeopleRowIds.has(wifeRowId)) {
            throw new ValidationError(
                `Families sheet row ${rowNumber}: WifeRowID ${wifeRowId} does not match any RowID in the People sheet.`
            );
        }

        const rawMarriageDate = marriageDateCol ? cellString(sheet, rowNumber, marriageDateCol, rowErrors) : null;

        families.push({
            familyId: familyIdRaw,
            husbandRowId,
            wifeRowId,
            MarriageDate: normalizeDate(rawMarriageDate, 'MarriageDate', 'Families', rowNumber, rowErrors, slashOrder),
            MarriagePlace: normalizeNameOrNull(marriagePlaceCol ? cellString(sheet, rowNumber, marriagePlaceCol, rowErrors) : null),
        });
    }

    return families;
}

function parseChildrenSheet(
    sheet: SheetGrid,
    validFamilyIds: Set<number>,
    validPeopleRowIds: Set<number>,
    rowErrors: string[]
): ParsedSpreadsheetChild[] {
    const headers = buildHeaderIndex(sheet);

    const familyIdCol = requireHeader(headers, 'FamilyID', 'Children');
    const childRowIdCol = requireHeader(headers, 'ChildRowID', 'Children');

    const children: ParsedSpreadsheetChild[] = [];

    for (const rowNumber of dataRows(sheet)) {
        const familyId = cellNumber(sheet, rowNumber, familyIdCol, rowErrors);
        const childRowId = cellNumber(sheet, rowNumber, childRowIdCol, rowErrors);

        if (familyId === null && childRowId === null) continue; // blank row

        if (familyId === null) {
            throw new ValidationError(`Children sheet row ${rowNumber}: FamilyID is missing.`);
        }
        if (childRowId === null) {
            throw new ValidationError(`Children sheet row ${rowNumber}: ChildRowID is missing.`);
        }
        if (!validFamilyIds.has(familyId)) {
            throw new ValidationError(
                `Children sheet row ${rowNumber}: FamilyID ${familyId} does not match any FamilyID in the Families sheet.`
            );
        }
        if (!validPeopleRowIds.has(childRowId)) {
            throw new ValidationError(
                `Children sheet row ${rowNumber}: ChildRowID ${childRowId} does not match any RowID in the People sheet.`
            );
        }

        children.push({ familyId, childRowId });
    }

    return children;
}
