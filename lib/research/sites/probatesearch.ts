import { defineSite } from '@/lib/research/site';

export default defineSite({
    id: 'probatesearch',
    name: 'Find a will',
    repository: { name: 'HM Courts and Tribunals Service', website: 'https://probatesearch.service.gov.uk' },
    factKinds: ['death'],
    regions: ['GB-ENG', 'GB-WLS'],
    status: 'form',
    verified: '2026-12-05',
    docs: 'https://probatesearch.service.gov.uk/',
    requires: ['surname'],
    // The probate calendar starts with the Court of Probate in 1858.
    years: { min: 1858 },
    search: {
        kind: 'form',
        url: 'https://probatesearch.service.gov.uk/',
        fields: [
            { label: 'surname', value: 'surname' },
            // It searches by year of death.
            { label: 'year', value: 'event.yearMid' },
        ],
    },
    prefill: { type: 'Document' },
});
