/**
 * The undo log every merge writes (people #28 ADR 0052, sources and families #489
 * ADR 0064): each row a merge changes, removes or adds is recorded in order with
 * the whole row as it was, so revert can play the log backwards and put back
 * exactly what was there. Each merge names the tables it may touch, with the
 * columns that identify one row; revert checks every table name against that list.
 */

export type Executor = { query: (sql: string, params: unknown[]) => Promise<{ rows: unknown[]; rowCount?: number | null }> };
export type Row = Record<string, unknown>;

/** A merge's tables, each with the columns that name one row. */
export type MergeTables = Readonly<Record<string, readonly string[]>>;

/** One step of the undo log. */
export type MergeOp<T extends string = string> =
    | { op: 'update'; table: T; key: Row; before: Row }
    | { op: 'delete'; table: T; row: Row }
    | { op: 'insert'; table: T; key: Row };

/** Generated columns: the database computes them, so nothing ever writes them. */
const GENERATED: Readonly<Record<string, ReadonlySet<string>>> = {
    People: new Set(['SearchName']),
    NameVariant: new Set(['SearchName']),
};

export const blank = (v: unknown) => (v == null || v === '' ? null : v);

const COLUMN_NAME = /^[A-Za-z][A-Za-z0-9]*$/;
export const q = (name: string) => {
    if (!COLUMN_NAME.test(name)) throw new Error(`Unexpected column name ${name}`);
    return `"${name}"`;
};

function keyOf(tables: MergeTables, table: string, row: Row): Row {
    return Object.fromEntries(tables[table].map((c) => [c, row[c] ?? null]));
}

/** `"A" IS NOT DISTINCT FROM $n AND …` for a key, from parameter `start`. */
function keyWhere(key: Row, start: number): { sql: string; params: unknown[] } {
    const cols = Object.keys(key);
    return {
        sql: cols.map((c, i) => `${q(c)} IS NOT DISTINCT FROM $${start + i}`).join(' AND '),
        params: cols.map((c) => key[c]),
    };
}

/** A value as a query parameter: a JSON value goes back as its text. */
function param(v: unknown): unknown {
    if (v != null && typeof v === 'object' && !(v instanceof Date)) return JSON.stringify(v);
    return v;
}

function writable(table: string, row: Row): string[] {
    const generated = GENERATED[table];
    return Object.keys(row).filter((c) => !generated?.has(c));
}

export async function rows(exec: Executor, sql: string, params: unknown[]): Promise<Row[]> {
    return (await exec.query(sql, params)).rows as Row[];
}

/** Records each change in order, and applies it. */
export class UndoLog<T extends string> {
    readonly ops: MergeOp<T>[] = [];
    constructor(private readonly exec: Executor, private readonly tables: Readonly<Record<T, readonly string[]>>) {}

    /**
     * The row as JSON, read again by its key: timestamps keep their microseconds
     * (a JS Date would drop them), so revert writes back exactly what was there.
     */
    private async exact(table: T, row: Row): Promise<Row> {
        const where = keyWhere(keyOf(this.tables, table, row), 1);
        const found = await this.exec.query(`SELECT to_jsonb(t) AS "r" FROM ${q(table)} t WHERE ${where.sql}`, where.params);
        if (found.rows.length !== 1) throw new Error(`Merge could not read ${table}`);
        return (found.rows[0] as { r: Row }).r;
    }

    /** Change some columns of one row, keeping the whole row as it was. */
    async update(table: T, row: Row, set: Row): Promise<void> {
        const before = await this.exact(table, row);
        const changed = Object.keys(set).filter((c) => blank(before[c]) !== blank(set[c]));
        if (changed.length === 0) return;
        const where = keyWhere(keyOf(this.tables, table, before), changed.length + 1);
        const result = await this.exec.query(
            `UPDATE ${q(table)} SET ${changed.map((c, i) => `${q(c)} = $${i + 1}`).join(', ')} WHERE ${where.sql}`,
            [...changed.map((c) => param(set[c])), ...where.params],
        );
        if ((result.rowCount ?? 0) !== 1) throw new Error(`Merge could not update ${table}`);
        this.ops.push({ op: 'update', table, key: keyOf(this.tables, table, { ...before, ...set }), before });
    }

    async remove(table: T, found: Row): Promise<void> {
        const row = await this.exact(table, found);
        const where = keyWhere(keyOf(this.tables, table, row), 1);
        const result = await this.exec.query(`DELETE FROM ${q(table)} WHERE ${where.sql}`, where.params);
        if ((result.rowCount ?? 0) !== 1) throw new Error(`Merge could not remove from ${table}`);
        this.ops.push({ op: 'delete', table, row });
    }

    async insert(table: T, values: Row): Promise<Row> {
        const cols = Object.keys(values);
        const result = await this.exec.query(
            `INSERT INTO ${q(table)} (${cols.map(q).join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`,
            cols.map((c) => param(values[c])),
        );
        const row = result.rows[0] as Row;
        this.ops.push({ op: 'insert', table, key: keyOf(this.tables, table, row) });
        return row;
    }
}

/** True when `ops` is an undo log over these tables only. */
export function isUndoLog(ops: unknown, tables: MergeTables): boolean {
    return Array.isArray(ops) && ops.every((o) => {
        const op = o as Partial<MergeOp> | null;
        return !!op && typeof op.table === 'string' && Object.prototype.hasOwnProperty.call(tables, op.table)
            && (op.op === 'update' || op.op === 'delete' || op.op === 'insert');
    });
}

function checkRow(treeTables: ReadonlySet<string>, table: string, row: Row, treeId: number): void {
    if (!row || typeof row !== 'object') throw new Error('Malformed merge snapshot');
    for (const c of Object.keys(row)) q(c);
    // A tree table's row must say which tree it is in; a legacy row may say NULL.
    if (treeTables.has(table) && (!('TreeId' in row) || (row.TreeId != null && row.TreeId !== treeId))) {
        throw new Error('Merge snapshot names another tree');
    }
}

/**
 * Play an undo log backwards, in the caller's transaction. `treeTables` are the
 * tables whose rows carry a TreeId, which must be the entry's tree.
 */
export async function replayUndoLog(exec: Executor, treeId: number, ops: MergeOp[], tables: MergeTables, treeTables: ReadonlySet<string>): Promise<void> {
    if (!isUndoLog(ops, tables)) throw new Error('Malformed merge snapshot');
    for (const op of [...ops].reverse()) {
        if (op.op === 'insert') {
            for (const c of Object.keys(op.key ?? {})) q(c);
            const where = keyWhere(keyOf(tables, op.table, op.key), 1);
            const scoped = treeTables.has(op.table);
            await exec.query(`DELETE FROM ${q(op.table)} WHERE ${where.sql}${scoped ? ` AND ("TreeId" = $${where.params.length + 1} OR "TreeId" IS NULL)` : ''}`,
                scoped ? [...where.params, treeId] : where.params);
        } else if (op.op === 'delete') {
            checkRow(treeTables, op.table, op.row, treeId);
            const cols = writable(op.table, op.row);
            await exec.query(
                `INSERT INTO ${q(op.table)} (${cols.map(q).join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`,
                cols.map((c) => param(op.row[c])),
            );
        } else {
            checkRow(treeTables, op.table, op.before, treeId);
            const cols = writable(op.table, op.before);
            const where = keyWhere(keyOf(tables, op.table, op.key), cols.length + 1);
            const scoped = treeTables.has(op.table);
            const result = await exec.query(
                `UPDATE ${q(op.table)} SET ${cols.map((c, i) => `${q(c)} = $${i + 1}`).join(', ')} WHERE ${where.sql}`
                    + (scoped ? ` AND ("TreeId" = $${cols.length + where.params.length + 1} OR "TreeId" IS NULL)` : ''),
                [...cols.map((c) => param(op.before[c])), ...where.params, ...(scoped ? [treeId] : [])],
            );
            if ((result.rowCount ?? 0) !== 1) throw new Error(`A ${op.table} row the merge moved is gone; the merge can't be reverted`);
        }
    }
}
