import { defineSite } from '@/lib/research/site';

export default defineSite({
    id: 'panb',
    name: 'Provincial Archives of New Brunswick',
    repository: { name: 'Provincial Archives of New Brunswick', website: 'https://archives.gnb.ca' },
    factKinds: ['name', 'birth', 'census', 'residence', 'marriage', 'death', 'burial'],
    regions: ['CA-NB'],
    // One search over its name databases; an ASP.NET postback form, so no shareable link.
    status: 'form',
    verified: '2026-12-05',
    docs: 'https://archives2.gnb.ca/Search/FEDS/Default.aspx?culture=en-CA',
    // It needs a family name and at least the first letter of a given name.
    requires: ['fullName'],
    search: {
        kind: 'form',
        url: 'https://archives2.gnb.ca/Search/FEDS/Default.aspx?culture=en-CA',
        fields: [
            { label: 'surname', value: 'surname' },
            { label: 'given_names', value: 'givenFirst' },
            { label: 'start_year', value: 'event.yearFrom' },
            { label: 'end_year', value: 'event.yearTo' },
        ],
    },
});
