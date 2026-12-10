/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { intentProps, warmWhenIdle } from '@/app/components/intent';
import { FamilyRecordRow } from '@/app/components/ui/FamilyRecordRow';

vi.mock('@/app/components/FamilyStack', () => ({ FamilyStack: () => null }));

describe('intentProps', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('warms on a hover that rests, not on a pointer passing through', () => {
    const warm = vi.fn();
    const p = intentProps(warm);
    p.onMouseEnter();
    vi.advanceTimersByTime(40);
    p.onMouseLeave();
    vi.advanceTimersByTime(200);
    expect(warm).not.toHaveBeenCalled();
    p.onMouseEnter();
    vi.advanceTimersByTime(100);
    expect(warm).toHaveBeenCalledTimes(1);
  });

  it('cancels the last row\'s pending hover when the pointer moves to the next', () => {
    const first = vi.fn();
    const second = vi.fn();
    intentProps(first).onMouseEnter();
    vi.advanceTimersByTime(40);
    intentProps(second).onMouseEnter();
    vi.advanceTimersByTime(200);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('warms at once on focus and on touch', () => {
    const warm = vi.fn();
    const p = intentProps(warm);
    p.onFocus();
    p.onTouchStart();
    expect(warm).toHaveBeenCalledTimes(2);
  });
});

describe('warmWhenIdle', () => {
  it('warms once the browser is idle, and not after it was cancelled', () => {
    vi.useFakeTimers();
    try {
      const warm = vi.fn();
      const cancel = warmWhenIdle(warm);
      cancel();
      vi.advanceTimersByTime(3000);
      expect(warm).not.toHaveBeenCalled();
      warmWhenIdle(warm);
      vi.advanceTimersByTime(3000);
      expect(warm).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('FamilyRecordRow', () => {
  it('reports intent to open the family', () => {
    const onIntent = vi.fn();
    render(<FamilyRecordRow href="/families/view?id=3" title="The Bergs" stack={[]} treeId={1} onIntent={onIntent} />);
    fireEvent.focus(screen.getByRole('link', { name: /The Bergs/ }));
    expect(onIntent).toHaveBeenCalledTimes(1);
  });
});
