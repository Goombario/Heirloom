import { defineSite } from '@/lib/research/site';

export default defineSite({
    id: 'freereg',
    name: 'FreeREG',
    repository: { name: 'FreeREG', website: 'https://www.freereg.org.uk' },
    factKinds: ['birth', 'marriage', 'burial'],
    regions: ['GB-ENG', 'GB-WLS', 'GB-SCT'],
    status: 'form',
    verified: '2026-12-05',
    docs: 'https://www.freereg.org.uk/search_queries/new',
    requires: ['surname'],
    search: {
        kind: 'form',
        url: 'https://www.freereg.org.uk/search_queries/new',
        fields: [
            // The site's own record type options.
            { label: 'type', const: 'Baptism', kinds: ['birth'] },
            { label: 'type', const: 'Marriage', kinds: ['marriage'] },
            { label: 'type', const: 'Burial', kinds: ['burial'] },
            { label: 'surname', value: 'surname' },
            { label: 'given_names', value: 'givenFirst' },
            { label: 'start_year', value: 'event.yearFrom' },
            { label: 'end_year', value: 'event.yearTo' },
            { label: 'county', value: 'event.county' },
        ],
    },
    prefill: { type: 'Church' },
});
