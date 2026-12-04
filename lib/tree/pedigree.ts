/**
 * The pedigree chart (#410): the ancestors tree as boxes, the start person on the
 * left and each generation a column to the right. Pure geometry, no React.
 */
export const PEDIGREE_MIN_GENERATIONS = 3;
export const PEDIGREE_MAX_GENERATIONS = 7;
/** Generations shown on screen when nothing is stored, counting the start person. */
export const PEDIGREE_DEFAULT_GENERATIONS = 4;
/** And on a phone, a screen wide. */
export const PEDIGREE_DEFAULT_GENERATIONS_PHONE = 3;

/** What a box shows (#410 B1): dates and places, or years only. */
export type PedigreeBoxes = 'full' | 'years';
export const PEDIGREE_BOXES = ['full', 'years'] as const satisfies readonly PedigreeBoxes[];
