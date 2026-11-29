/**
 * The coarse phases of a GEDCOM import, in order. The browser (PGlite) build
 * runs the whole import in the page, where a 5,000-person file takes about a
 * minute, so the service reports each phase as it starts and the import page
 * shows real progress instead of an unmoving bar (ST-1). Through the long
 * phases it also reports records done (#314), and a hosted import streams the
 * same reports back from its one request when the client asks for them.
 *
 * A merge import has no separate `events` phase (events go in with their
 * people and families), so progress may skip a step; it never goes backwards.
 */
export const GEDCOM_IMPORT_STEPS = ['reading', 'sources', 'people', 'families', 'events', 'places'] as const;

export type GedcomImportStep = typeof GEDCOM_IMPORT_STEPS[number];

/** One progress report: a phase starting (no count), or records done within it (#314). */
export interface GedcomImportProgress {
  step: GedcomImportStep;
  done?: number;
  total?: number;
}

/**
 * Each phase's rough share of an import's time, measured on the 4,834-person
 * audit tree (overwrite: people about 58%, the rest 5-15% each), so the bar moves
 * at a steady pace instead of jumping a sixth per phase.
 */
const STEP_WEIGHTS: Record<GedcomImportStep, number> = {
  reading: 7, sources: 2, people: 55, families: 12, events: 12, places: 12,
};

/** How far through the whole import a report is, 0 to 1. Never goes backwards across phases. */
export function importFraction(progress: GedcomImportProgress | null): number {
  if (!progress) return 0;
  const index = GEDCOM_IMPORT_STEPS.indexOf(progress.step);
  if (index < 0) return 0;
  const all = GEDCOM_IMPORT_STEPS.reduce((n, s) => n + STEP_WEIGHTS[s], 0);
  const before = GEDCOM_IMPORT_STEPS.slice(0, index).reduce((n, s) => n + STEP_WEIGHTS[s], 0);
  const within = progress.total ? Math.min(1, (progress.done ?? 0) / progress.total) : 0;
  return (before + STEP_WEIGHTS[progress.step] * within) / all;
}
