import { defineSite } from '@/lib/research/site';

export default defineSite({
    id: 'ellisisland',
    name: 'Ellis Island Passenger Search',
    repository: { name: 'Statue of Liberty-Ellis Island Foundation', website: 'https://www.statueofliberty.org' },
    factKinds: ['immigration'],
    regions: ['US'],
    status: 'form',
    verified: '2026-12-05',
    docs: 'https://www.statueofliberty.org/arrival-search/',
    requires: ['surname'],
    // The span of its arrival year filter.
    years: { min: 1790, max: 1974 },
    search: {
        kind: 'form',
        url: 'https://www.statueofliberty.org/arrival-search/',
        fields: [
            { label: 'surname', value: 'surname' },
            { label: 'given_names', value: 'givenFirst' },
            { label: 'year', value: 'event.yearMid' },
            { label: 'birth_year', value: 'birth.yearMid' },
        ],
    },
    prefill: { type: 'Document' },
});
