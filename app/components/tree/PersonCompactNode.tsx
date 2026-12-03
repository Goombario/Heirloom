import React, { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Handle, Position, NodeProps, useStore } from 'reactflow';
import { FlowNodeData } from './types';
import ProfileImage from '../ProfileImage';
import { useTree } from '@/app/contexts/TreeContext';
import { COMPACT_CARD_WIDTH, compactCardHeight } from '@/lib/tree/geometry';
import { personCardModel, fitCompactName, fitZoomedOutCompactName, secondNameLang, type NameMeasure } from './personCardModel';
import { TreeCardLifespan } from './TreeCardLifespan';
import { sexColorName } from '@/lib/utils/avatar';
import { RepeatPill, TwinBadge, useJumpToCard } from './RepeatPill';
import { OtherMarriagesStack } from './OtherMarriagesStack';
import { StepTag } from './StepTag';
import { MarriageRings, MarriageBadge } from './MarriageMarks';
import { RelateBadge, relateClass } from './RelateMark';
import { StatusMark } from '../ui/StatusMark';

/** The card's padding left of the content: the 4px sex line plus 8px before a
 *  photo, 10px before the text when there is none; 8px on the right. */
const PAD_PHOTO = 12;
const PAD_TEXT = 14;
const PAD_RIGHT = 8;
/** The photo shrinks to 32px (6px gap) when the age or status mark is on, so a
 *  full date range, the age and the corner mark all fit beside it. */
const PHOTO_FULL = 36;
const PHOTO_SMALL = 32;
/** Room the name keeps clear of the corner status mark (16px when the
 *  Accessibility option grows the mark to 14px). */
const STATUS_ROOM = 12;
const STATUS_ROOM_SYMBOLS = 16;

/** The text column's width: the card less its 1px borders, the padding and the
 *  photo and its gap, less 1px so a word that measures right up to the edge
 *  still clears it. */
function textWidth(photo: number | null): number {
  if (photo === null) return COMPACT_CARD_WIDTH - 2 - PAD_TEXT - PAD_RIGHT - 1;
  return COMPACT_CARD_WIDTH - 2 - PAD_PHOTO - photo - (photo === PHOTO_SMALL ? 6 : 8) - PAD_RIGHT - 1;
}

/**
 * The name's width in the card's own font, measured on a canvas the way the
 * browser will set it (#379). The family is the page's body font, read once.
 * Without a DOM (tests, the server render) it estimates from a typical
 * semibold sans letter width.
 */
let measureCtx: CanvasRenderingContext2D | null | undefined;
let bodyFamily = '';
const measureName: NameMeasure = (text, fontSize) => {
  if (measureCtx === undefined) {
    measureCtx = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
    if (measureCtx) bodyFamily = getComputedStyle(document.body).fontFamily || 'sans-serif';
  }
  if (!measureCtx) return text.length * fontSize * 0.58;
  measureCtx.font = `600 ${fontSize}px ${bodyFamily}`;
  return measureCtx.measureText(text).width;
};

/** True once the page's web fonts have loaded, so names are measured (and
 *  re-measured) in the real font rather than its fallback. */
function useFontsReady(): boolean {
  const [ready, setReady] = useState(() => typeof document === 'undefined' || !document.fonts || document.fonts.status === 'loaded');
  useEffect(() => {
    if (ready || !document.fonts) return;
    let live = true;
    document.fonts.ready.then(() => { if (live) setReady(true); });
    return () => { live = false; };
  }, [ready]);
  return ready;
}

/**
 * PersonCompactNode — the Vertical compact card (156×62, #379).
 *
 * For trees with few photos: a 4px line down the card's left edge in the sex
 * colour, then the photo (a 36px circle, 32px when the age or status mark is on)
 * only when the person has one; without a photo the name takes the whole width,
 * with no initials. The name is fitted by `fitCompactName` to two lines, then
 * the optional second name line (14px taller) and the dates or the chosen fact,
 * with the age, when ages are on, anchored to the card's bottom-right corner. The
 * dates line keeps the age's room free, and the age is left out rather than
 * push the dates off. The status mark sits in the
 * top-right corner, and the name keeps clear of it.
 *
 * In colourblind mode the edge line also tells sex apart: long dashes for men,
 * short dashes for women, dots for non-binary and solid when unknown
 * (globals.css). Every other mark (step tag, stacks, marriage numbers, badges,
 * outlines) is the same as on the other two cards; derivation is shared via
 * `personCardModel`.
 */
const PersonCompactNode: React.FC<NodeProps<FlowNodeData>> = ({ data }) => {
  const isZoomedOut = useStore((s) => s.transform[2] < 0.6);
  const { activeTreeId } = useTree();
  const person = data.person;
  const personId = 'id' in person ? person.id : 0;
  const tc = useTranslations('common');
  // With Nickname as the second name, the main line is the original name.
  const { displayName, status, age } = personCardModel(data.mainName ? { ...person, name: data.mainName } : person);
  const secondNameOn = !!data.secondNameOn;
  const shownAge = data.showAgeIndicator ? age : null;
  const statusOn = data.showStatusMark !== false;
  const { lifespan } = person;
  const hasDates = !!lifespan && !!(lifespan.birth || lifespan.death);
  const hasPhoto = person.photoMediaId != null;
  const photo = !hasPhoto ? null : statusOn || shownAge !== null ? PHOTO_SMALL : PHOTO_FULL;
  // The Accessibility option grows the corner mark to 14px to keep its symbol legible.
  const symbols = typeof document !== 'undefined' && document.documentElement.dataset.statusSymbols === 'on';
  const nameWidth = textWidth(photo) - (statusOn ? (symbols ? STATUS_ROOM_SYMBOLS : STATUS_ROOM) : 0);
  const fontsReady = useFontsReady();
  const fitted = useMemo(
    () => (isZoomedOut ? fitZoomedOutCompactName : fitCompactName)(displayName, nameWidth, measureName),
    // fontsReady re-measures once the real font is in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [displayName, fontsReady, isZoomedOut, nameWidth],
  );

  // The age shows only while its reserved room still sits on the dates line.
  const ageRoomRef = useRef<HTMLSpanElement>(null);
  const [ageFits, setAgeFits] = useState(true);
  useLayoutEffect(() => {
    const room = ageRoomRef.current;
    if (!room) return;
    const line = room.parentElement!;
    setAgeFits(room.offsetTop - line.offsetTop < line.clientHeight);
  }, [shownAge, fitted, fontsReady, lifespan, data.underName, data.underText, isZoomedOut, secondNameOn]);

  const repeatOf = data.repeatOf;
  // A step-child or a partner's other marriage, drawn faded (#350).
  const faded = ('stepOf' in person && person.stepOf !== undefined) || ('step' in person && !!person.step) || !!data.stepLine;
  // A step-child itself says so in words (#365).
  const stepChild = !repeatOf && 'step' in person && !!person.step;
  // Another marriage not drawn here (#349): a stack behind the card re-roots on them.
  const stacked = !repeatOf && !!data.isSpouse && 'otherMarriage' in person && !!person.otherMarriage && !!personId && !!data.onPersonDoubleClick;
  const jumpToFull = useJumpToCard(repeatOf);
  const handleClick = (e: React.MouseEvent) => {
    if (repeatOf) { jumpToFull(); return; }
    if (personId && data.onPersonClick) data.onPersonClick(personId, { shift: e.shiftKey });
  };
  const handleDoubleClick = (e: React.MouseEvent) => {
    if (repeatOf) { e.stopPropagation(); return; }
    if (personId && data.onPersonDoubleClick) {
      e.stopPropagation();
      data.onPersonDoubleClick(personId);
    }
  };

  return (
    <>
      <Handle type="source" position={Position.Top} id="top" style={{ opacity: 0 }} />
      <Handle type="target" position={Position.Top} id="top-target" style={{ opacity: 0 }} />
      <Handle type="source" position={Position.Bottom} id="bottom" style={{ opacity: 0 }} />
      <Handle type="target" position={Position.Bottom} id="bottom-target" style={{ opacity: 0 }} />
      <Handle type="source" position={Position.Right} id="right" style={{ opacity: 0 }} />
      <Handle type="target" position={Position.Left} id="left" style={{ opacity: 0 }} />

      {repeatOf && <RepeatPill onJump={jumpToFull} />}
      {stacked && <OtherMarriagesStack name={displayName} step={4} onOpen={() => data.onPersonDoubleClick?.(personId)} />}
      <RelateBadge relate={data.relate} />
      <MarriageRings data={data} />
      <MarriageBadge data={data} />
      {stepChild && <StepTag bar />}
      {!repeatOf && data.twins?.[0] && <TwinBadge name={displayName} twin={data.twins[0]} />}
      <div
        data-person-id={personId || undefined}
        onClick={handleClick}
        onDoubleClick={handleDoubleClick}
        onMouseEnter={data.onCoupleHover ? () => data.onCoupleHover!([data.parentPersonId!, personId]) : undefined}
        onMouseLeave={data.onCoupleHover ? () => data.onCoupleHover!(null) : undefined}
        className={`tree-compact-card bg-card rounded-lg shadow-md cursor-pointer hover:shadow-lg transition-shadow border border-border ${
          repeatOf ? 'tree-card--repeat' : `${faded ? 'tree-card--step ' : ''}${data.isSidebarSelected ? 'tree-card--picked' : data.isSelected ? 'tree-card--target' : ''}`
        }${relateClass(data.relate)}`}
        data-sex={sexColorName(person.sex)}
        data-cb={data.colorblindMode ? '' : undefined}
        data-status-on={statusOn ? '' : undefined}
        style={{
          width: `${COMPACT_CARD_WIDTH}px`,
          height: `${compactCardHeight(secondNameOn)}px`,
          paddingLeft: `${photo !== null ? PAD_PHOTO : PAD_TEXT}px`,
          gap: `${photo === PHOTO_SMALL ? 6 : 8}px`,
        }}
      >
        <span aria-hidden="true" className="tree-compact-line" />
        {statusOn && <StatusMark status={status} size="tree" className="tree-compact-status" label={tc(status)} />}
        {photo !== null && (
          <div className="tree-compact-photo" style={{ width: `${photo}px`, height: `${photo}px` }}>
            <ProfileImage
              mediaId={person.photoMediaId!}
              treeId={activeTreeId}
              alt={displayName}
              focalX={'focalX' in person ? person.focalX : undefined}
              focalY={'focalY' in person ? person.focalY : undefined}
              focalRadius={'focalRadius' in person ? person.focalRadius : undefined}
              containerWidth={photo}
              containerHeight={photo}
              circular={true}
            />
          </div>
        )}

        <div className="tree-compact-text">
          <p
            className="tree-compact-name"
            style={{ fontSize: `${fitted.fontSize}px` }}
          >
            {fitted.text}
          </p>
          {/* The second name line keeps its height when this person has no name of
              the chosen type, so a row stays level. */}
          {secondNameOn && !isZoomedOut && (
            <p
              className="tree-compact-second-name"
              lang={data.secondName ? secondNameLang(data.secondName) : undefined}
              title={data.secondName ?? undefined}
            >
              {data.secondName}
            </p>
          )}
          {!isZoomedOut && (data.underName || hasDates || shownAge !== null) && (
            <div className="tree-compact-meta">
              {data.underName ? (
                <span className="tree-compact-dates tree-card-under" title={data.underText ?? undefined}>
                  {data.underText ?? ' '}
                </span>
              ) : hasDates ? (
                <span className="tree-compact-dates">
                  <TreeCardLifespan lifespan={lifespan} />
                </span>
              ) : null}
              {/* Keeps the age's room at the end of the line, so the dates never
                  run under it; with no room it wraps onto the clipped second
                  line, and the age is left out rather than push the dates off. */}
              {shownAge !== null && <span ref={ageRoomRef} aria-hidden="true" className="tree-compact-age tree-compact-age--room">{shownAge}</span>}
            </div>
          )}
        </div>
        {/* The age itself, anchored to the card's bottom-right corner. */}
        {!isZoomedOut && shownAge !== null && ageFits && <span aria-hidden="true" className="tree-compact-age tree-compact-age--corner">{shownAge}</span>}
      </div>
    </>
  );
};

export default memo(PersonCompactNode);
