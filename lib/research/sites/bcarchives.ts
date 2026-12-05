import { defineSite } from '@/lib/research/site';

export default defineSite({
    id: 'bcarchives',
    name: 'BC Archives Genealogy',
    repository: { name: 'Royal BC Museum', website: 'https://royalbcmuseum.bc.ca' },
    factKinds: ['birth', 'marriage', 'death'],
    regions: ['CA-BC'],
    status: 'form',
    verified: '2026-12-05',
    docs: 'https://search-collections.royalbcmuseum.bc.ca/Genealogy',
    requires: ['surname'],
    search: {
        kind: 'form',
        url: 'https://search-collections.royalbcmuseum.bc.ca/Genealogy',
        fields: [
            // The site's own event checkboxes.
            { label: 'type', const: 'Births', kinds: ['birth'] },
            { label: 'type', const: 'Marriages', kinds: ['marriage'] },
            { label: 'type', const: 'Deaths', kinds: ['death'] },
            { label: 'surname', value: 'surname' },
            { label: 'given_names', value: 'givenFirst' },
            { label: 'place', value: 'event.locality' },
            { label: 'start_year', value: 'event.yearFrom' },
            { label: 'end_year', value: 'event.yearTo' },
        ],
    },
    prefill: { type: 'Vital' },
});
