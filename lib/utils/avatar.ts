/**
 * Single source of truth for the person Sex → avatar gradient class mapping.
 *
 * The gradient classes (`avatar-male` / `avatar-female` / `avatar-nonbinary` /
 * `avatar-neutral`) are defined in `app/globals.css` and driven by the muted,
 * colourblind-safe `--color-{male,female,nonbinary,neutral}` tokens. Every
 * avatar surface — the shared `PersonAvatar`, `ui/Avatar`, the person-detail
 * hero, list rows, pickers, and the places face-stacks — routes through here so
 * the sex→colour rule (and the non-binary branch) lives in exactly one place.
 *
 * `Sex` is stored as a free-form string (`'M'` / `'F'` / `'X'` / null); any
 * value that isn't a recognised code falls back to the neutral disc.
 */
export function avatarClass(sex: string | null | undefined): string {
    return `avatar-${sexColorName(sex)}`;
}

/** The sex colour's name, as in the `--color-{name}` token: `male`, `female`,
 *  `nonbinary`, or `neutral` for anything unrecognised. The tree's compact card
 *  draws its ring from it (#379). */
export function sexColorName(sex: string | null | undefined): 'male' | 'female' | 'nonbinary' | 'neutral' {
    if (sex === 'M') return 'male';
    if (sex === 'F') return 'female';
    if (sex === 'X') return 'nonbinary';
    return 'neutral';
}
