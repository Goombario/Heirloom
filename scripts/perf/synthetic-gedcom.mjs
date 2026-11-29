/**
 * Write a synthetic GEDCOM for the perf harness: made-up names and places, no
 * real family data, the same file for the same arguments (seeded PRNG), so any
 * machine or cloud session can rebuild the dataset a baseline was recorded on.
 *
 * Shape: founding couples, then generations of families with 1-5 children each
 * until the people count is reached. Every person has a birth (date + place),
 * older people a death, about a third a residence; marriages carry a date and
 * place. Names include "John" and "Smith" so the search endpoints in config.mjs
 * return rows.
 *
 * Usage: node scripts/perf/synthetic-gedcom.mjs <people> [out.ged] [seed]
 *   node scripts/perf/synthetic-gedcom.mjs 2500 /tmp/perf-2500.ged
 */
import { writeFileSync } from 'node:fs';

const target = Number(process.argv[2] ?? 2500);
const out = process.argv[3] ?? `perf-${target}.ged`;
let seed = Number(process.argv[4] ?? 20261129) >>> 0;

// mulberry32: small, fast, deterministic.
function rand() {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = (a) => a[Math.floor(rand() * a.length)];
const int = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));

const MALE = ['John', 'William', 'James', 'Henry', 'Thomas', 'Arthur', 'Walter', 'Albert', 'Frederick', 'Samuel', 'Edward', 'George', 'Harold', 'Ernest', 'Frank', 'Joseph', 'Charles', 'Robert', 'Alfred', 'Hugh'];
const FEMALE = ['Mary', 'Elizabeth', 'Margaret', 'Alice', 'Florence', 'Edith', 'Annie', 'Clara', 'Ellen', 'Agnes', 'Martha', 'Ada', 'Ivy', 'Rose', 'Grace', 'Emily', 'Harriet', 'Louisa', 'Jane', 'Nora'];
const SURNAMES = ['Smith', 'Archer', 'Bramble', 'Cotter', 'Dunmore', 'Ellery', 'Fairweather', 'Gable', 'Hollis', 'Inchley', 'Jessop', 'Kettering', 'Lockwood', 'Marlow', 'Nettle', 'Oakes', 'Pennick', 'Quarrie', 'Rook', 'Sallow', 'Thatcher', 'Underhill', 'Vane', 'Whitlock', 'Yarrow', 'Ashdown', 'Birchall', 'Crane', 'Dovecote', 'Elstow'];
const TOWN_A = ['Ash', 'Brook', 'Cold', 'Elm', 'Fern', 'Glen', 'Hart', 'Ivy', 'Kings', 'Lark', 'Mill', 'North', 'Oak', 'Pen', 'Red', 'Stone', 'Thorn', 'West', 'Wold', 'Yew'];
const TOWN_B = ['bury', 'field', 'ford', 'ham', 'ley', 'mouth', 'stead', 'ton', 'wick', 'worth'];
const COUNTIES = ['Northshire', 'Westmarch', 'Eastdale', 'Southmoor', 'Highwold', 'Lowfen', 'Middlemere', 'Riverby', 'Hillcrest', 'Seaford'];
const COUNTRIES = ['Albion', 'Norland', 'Westria'];
const PLACES = [];
for (const a of TOWN_A) for (const b of TOWN_B) PLACES.push(`${a}${b}, ${pick(COUNTIES)}, ${pick(COUNTRIES)}`);
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const date = (y) => (rand() < 0.15 ? `ABT ${y}` : rand() < 0.2 ? `${y}` : `${int(1, 28)} ${pick(MONTHS)} ${y}`);

const people = []; // { id, sex, given, surname, born, famc, fams: [] }
const families = []; // { id, husb, wife, children: [], married }
const person = (sex, surname, born, famc = null) => {
  const p = { id: people.length + 1, sex, given: pick(sex === 'M' ? MALE : FEMALE), surname, born, famc, fams: [] };
  people.push(p);
  return p;
};

// Founders: one couple per 40 target people, born 1700-1760.
const founders = Math.max(2, Math.round(target / 40));
let open = [];
for (let i = 0; i < founders; i++) {
  const h = person('M', pick(SURNAMES), int(1700, 1760));
  const w = person('F', pick(SURNAMES), h.born + int(-4, 6));
  open.push([h, w]);
}

while (people.length < target && open.length) {
  const next = [];
  for (const [h, w] of open) {
    if (people.length >= target) break;
    const fam = { id: families.length + 1, husb: h.id, wife: w.id, children: [], married: Math.max(h.born, w.born) + int(19, 30) };
    families.push(fam);
    h.fams.push(fam.id);
    w.fams.push(fam.id);
    const kids = int(1, 5);
    for (let k = 0; k < kids && people.length < target; k++) {
      const c = person(rand() < 0.5 ? 'M' : 'F', h.surname, fam.married + 1 + k * int(1, 3), fam.id);
      fam.children.push(c.id);
      // Most children marry someone from outside the tree.
      if (rand() < 0.75 && people.length < target) {
        const spouse = person(c.sex === 'M' ? 'F' : 'M', pick(SURNAMES), c.born + int(-5, 5));
        next.push(c.sex === 'M' ? [c, spouse] : [spouse, c]);
      }
    }
  }
  open = next;
}

const L = ['0 HEAD', '1 SOUR HEIRLOOM-PERF', '1 GEDC', '2 VERS 5.5.1', '2 FORM LINEAGE-LINKED', '1 CHAR UTF-8'];
for (const p of people) {
  L.push(`0 @I${p.id}@ INDI`, `1 NAME ${p.given} /${p.surname}/`, `2 GIVN ${p.given}`, `2 SURN ${p.surname}`, `1 SEX ${p.sex}`);
  L.push('1 BIRT', `2 DATE ${date(p.born)}`, `2 PLAC ${pick(PLACES)}`);
  if (p.born < 1925 || rand() < 0.2) L.push('1 DEAT', `2 DATE ${date(p.born + int(30, 95))}`, `2 PLAC ${pick(PLACES)}`);
  if (rand() < 0.35) L.push('1 RESI', `2 DATE ${date(p.born + int(18, 40))}`, `2 PLAC ${pick(PLACES)}`);
  if (p.famc) L.push(`1 FAMC @F${p.famc}@`);
  for (const f of p.fams) L.push(`1 FAMS @F${f}@`);
}
for (const f of families) {
  L.push(`0 @F${f.id}@ FAM`, `1 HUSB @I${f.husb}@`, `1 WIFE @I${f.wife}@`, '1 MARR', `2 DATE ${date(f.married)}`, `2 PLAC ${pick(PLACES)}`);
  for (const c of f.children) L.push(`1 CHIL @I${c}@`);
}
L.push('0 TRLR', '');
writeFileSync(out, L.join('\n'));
console.log(`${out}: ${people.length} people, ${families.length} families, ${PLACES.length} places`);
