/**
 * Every record site, in the order the search tab lists them. Adding a site is
 * a site file, one line here and its message strings (docs/research-sites.md).
 */

import type { SiteDefinition } from '@/lib/research/site';
import automatedgenealogy from './automatedgenealogy';
import bcarchives from './bcarchives';
import canadiana from './canadiana';
import chroniclingamerica from './chroniclingamerica';
import cvwm from './cvwm';
import digitalarkivet from './digitalarkivet';
import ellisisland from './ellisisland';
import familysearch from './familysearch';
import findagrave from './findagrave';
import freebmd from './freebmd';
import freecen from './freecen';
import freereg from './freereg';
import geneteka from './geneteka';
import internetarchive from './internetarchive';
import irishgenealogy from './irishgenealogy';
import lac from './lac';
import laccensus from './laccensus';
import manitobavitals from './manitobavitals';
import novascotia from './novascotia';
import openarchives from './openarchives';
import panb from './panb';
import paperspast from './paperspast';
import probatesearch from './probatesearch';
import trove from './trove';

export const SITES: readonly SiteDefinition[] = [
    familysearch,
    findagrave,
    chroniclingamerica,
    trove,
    freebmd,
    freecen,
    freereg,
    probatesearch,
    internetarchive,
    // United States
    ellisisland,
    // Canada
    lac,
    laccensus,
    canadiana,
    cvwm,
    novascotia,
    automatedgenealogy,
    manitobavitals,
    bcarchives,
    panb,
    // Netherlands and Belgium
    openarchives,
    // Ireland
    irishgenealogy,
    // New Zealand
    paperspast,
    // Norway
    digitalarkivet,
    // Poland
    geneteka,
];
