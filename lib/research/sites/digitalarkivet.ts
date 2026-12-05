import { defineSite } from '@/lib/research/site';

export default defineSite({
    id: 'digitalarkivet',
    name: 'Digitalarkivet',
    repository: { name: 'Arkivverket', website: 'https://www.arkivverket.no' },
    factKinds: ['name', 'birth', 'census', 'residence', 'marriage', 'immigration', 'death', 'burial'],
    regions: ['NO'],
    status: 'form',
    verified: '2026-12-05',
    docs: 'https://www.digitalarkivet.no/en/search/persons/advanced',
    requires: ['surname'],
    search: {
        kind: 'form',
        url: 'https://www.digitalarkivet.no/en/search/persons/advanced',
        fields: [
            { label: 'given_names', value: 'givenFirst' },
            { label: 'surname', value: 'surname' },
            { label: 'birth_year', value: 'birth.yearMid' },
            // Its "Event year".
            { label: 'year', value: 'event.yearMid' },
        ],
    },
});
