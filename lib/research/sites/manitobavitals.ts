import { defineSite } from '@/lib/research/site';

export default defineSite({
    id: 'manitobavitals',
    name: 'Manitoba Vital Statistics',
    repository: { name: 'Manitoba Vital Statistics Branch', website: 'https://vitalstats.gov.mb.ca' },
    factKinds: ['birth', 'marriage', 'death'],
    regions: ['CA-MB'],
    // Its search keeps choices in a session, so a link can't fill it.
    status: 'form',
    verified: '2026-12-05',
    docs: 'https://vitalstats.gov.mb.ca/Query.php',
    requires: ['surname'],
    search: {
        kind: 'form',
        url: 'https://vitalstats.gov.mb.ca/Query.php',
        fields: [
            // The site's own event choices.
            { label: 'type', const: 'Births', kinds: ['birth'] },
            { label: 'type', const: 'Marriages', kinds: ['marriage'] },
            { label: 'type', const: 'Deaths', kinds: ['death'] },
            { label: 'surname', value: 'surname' },
            { label: 'given_names', value: 'givenFirst' },
            { label: 'place', value: 'event.locality' },
            { label: 'year', value: 'event.yearMid' },
        ],
    },
    prefill: { type: 'Vital' },
});
