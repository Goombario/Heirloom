import { defineSite } from '@/lib/research/site';

export default defineSite({
    id: 'geneteka',
    name: 'Geneteka',
    repository: { name: 'Polskie Towarzystwo Genealogiczne', website: 'https://genealodzy.pl' },
    factKinds: ['birth', 'marriage', 'death'],
    regions: ['PL'],
    status: 'form',
    verified: '2026-12-05',
    docs: 'https://geneteka.genealodzy.pl/index.php?op=gt&lang=eng',
    requires: ['surname'],
    search: {
        kind: 'form',
        url: 'https://geneteka.genealodzy.pl/index.php?op=gt&lang=eng',
        fields: [
            { label: 'type', const: 'Births', kinds: ['birth'] },
            { label: 'type', const: 'Marriages', kinds: ['marriage'] },
            { label: 'type', const: 'Deaths', kinds: ['death'] },
            { label: 'surname', value: 'surname' },
            { label: 'given_names', value: 'givenFirst' },
            { label: 'start_year', value: 'event.yearFrom' },
            { label: 'end_year', value: 'event.yearTo' },
        ],
    },
});
