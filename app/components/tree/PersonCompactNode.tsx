import React, { memo, useEffect, useMemo, useState } from 'react';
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

/** The round portrait, ring included (2.5px ring, 2px gap). */
const PORTRAIT = 36;
const PORTRAIT_INNER = PORTRAIT - 2 * 2.5 - 2 * 2;
/** The text column: the card less its 1px borders, 7px left and 8px right
 *  padding, the portrait and the 8px gap after it (83px), less 1px so a word
 *  that measures right up to the edge still clears it. */
const NAME_WIDTH = COMPACT_CARD_WIDTH - 2 - 7 - 8 - PORTRAIT - 8 - 1;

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
 * PersonCompactNode — the Vertical compact card (144×62, #379).
 *
 * For trees with few photos: a 36px round portrait at the left, in a ring in the
 * sex colour (initials on a tint of it, or the photo clipped to the circle), with
 * the status mark on its bottom-right and the age, when ages are on, under it.
 * The text sits beside it: the name (two lines, fitted by `fitCompactName`),
 * the optional second name line (14px taller) and the dates or the chosen fact.
 *
 * In colourblind mode the ring's line also tells sex apart: long dashes for men,
 * dashed for women, dotted for non-binary and solid when unknown (globals.css).
 * Every other mark (step tag, stacks, marriage numbers, badges, outlines) is the
 * same as on the other two cards; derivation is shared via `personCardModel`.
 */
const PersonCompactNode: React.FC<NodeProps<FlowNodeData>> = ({ data }) => {
  const isZoomedOut = useStore((s) => s.transform[2] < 0.6);
  const { activeTreeId } = useTree();
  const person = data.person;
  const personId = 'id' in person ? person.id : 0;
  const tc = useTranslations('common');
  // With Nickname as the second name, the main line is the original name.
  const { displayName, initials, status, age } = personCardModel(data.mainName ? { ...person, name: data.mainName } : person);
  const secondNameOn = !!data.secondNameOn;
  const shownAge = data.showAgeIndicator ? age : null;
  const { lifespan } = person;
  const fontsReady = useFontsReady();
  const fitted = useMemo(
    () => (isZoomedOut ? fitZoomedOutCompactName : fitCompactName)(displayName, NAME_WIDTH, measureName),
    // fontsReady re-measures once the real font is in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [displayName, fontsReady, isZoomedOut],
  );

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
        style={{ width: `${COMPACT_CARD_WIDTH}px`, height: `${compactCardHeight(secondNameOn)}px` }}
      >
        <div className="tree-compact-side">
          <div
            className={`tree-compact-portrait${data.colorblindMode ? ' is-cb' : ''}`}
            data-sex={sexColorName(person.sex)}
          >
            <div className="tree-compact-portrait__in">
              {person.photoMediaId != null ? (
                <ProfileImage
                  mediaId={person.photoMediaId}
                  treeId={activeTreeId}
                  alt={displayName}
                  focalX={'focalX' in person ? person.focalX : undefined}
                  focalY={'focalY' in person ? person.focalY : undefined}
                  focalRadius={'focalRadius' in person ? person.focalRadius : undefined}
                  containerWidth={PORTRAIT_INNER}
                  containerHeight={PORTRAIT_INNER}
                  circular={true}
                />
              ) : (
                <span aria-hidden="true">{initials}</span>
              )}
            </div>
            {data.showStatusMark !== false && <StatusMark status={status} size="tree" corner label={tc(status)} />}
          </div>
          {shownAge !== null && <span aria-hidden="true" className="tree-compact-age">{shownAge}</span>}
        </div>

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
          {!isZoomedOut && data.underName && (
            <p className="tree-compact-dates tree-card-under" title={data.underText ?? undefined}>
              {data.underText ?? ' '}
            </p>
          )}
          {!isZoomedOut && !data.underName && lifespan && (lifespan.birth || lifespan.death) && (
            <p className="tree-compact-dates">
              <TreeCardLifespan lifespan={lifespan} />
            </p>
          )}
        </div>
      </div>
    </>
  );
};

export default memo(PersonCompactNode);
