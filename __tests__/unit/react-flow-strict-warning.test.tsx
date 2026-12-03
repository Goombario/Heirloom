/** @vitest-environment happy-dom */
import { StrictMode } from 'react';
import { render } from '@testing-library/react';
import ReactFlow, { ReactFlowProvider } from 'reactflow';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { quietReactFlowStrictModeWarning } from '@/app/components/tree/quietReactFlowStrictModeWarning';

const nodeTypes = { person: () => null };

describe('React Flow’s Strict Mode nodeTypes warning', () => {
  const env = process.env.NODE_ENV;
  afterEach(() => { (process.env as Record<string, string | undefined>).NODE_ENV = env; vi.restoreAllMocks(); });

  it('is dropped in development, and every other React Flow warning still shows', () => {
    (process.env as Record<string, string>).NODE_ENV = 'development';
    const seen = vi.spyOn(console, 'warn').mockImplementation(() => {});
    quietReactFlowStrictModeWarning();
    // Module-constant types under Strict Mode: React Flow 11 warns error002 here without the filter.
    render(<StrictMode><ReactFlowProvider><ReactFlow nodes={[]} edges={[]} nodeTypes={nodeTypes} /></ReactFlowProvider></StrictMode>);
    const messages = seen.mock.calls.map((c) => String(c[0]));
    expect(messages.some((m) => m.includes('new nodeTypes or edgeTypes object'))).toBe(false);
    // happy-dom lays nothing out, so the container-size warning (error004) still comes through.
    expect(messages.some((m) => m.includes('error#004'))).toBe(true);
  });
});
