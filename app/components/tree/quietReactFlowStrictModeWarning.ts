/**
 * React Flow 11 warns "It looks like you've created a new nodeTypes or edgeTypes
 * object" (error002) on every mount in development, even though TreeVisualization's
 * nodeTypes and edgeTypes are module constants. The check runs inside a useMemo and
 * compares the type keys with the last call's; React's Strict Mode calls a useMemo
 * twice on mount, so the second call always sees the same keys and warns. It fires
 * during the first render, before a `<ReactFlow onError>` prop reaches the store, so
 * the prop can't catch it. @xyflow/react 12 checks the object's identity instead.
 *
 * Development only: drops that one message and passes every other warning through.
 * Remove with the move to @xyflow/react.
 */
const ERROR_002 = "[React Flow]: It looks like you've created a new nodeTypes or edgeTypes object.";

let installed = false;

export function quietReactFlowStrictModeWarning(): void {
  if (installed || process.env.NODE_ENV !== 'development' || typeof window === 'undefined') return;
  installed = true;
  const warn = console.warn.bind(console);
  console.warn = (...args: unknown[]) => {
    if (typeof args[0] === 'string' && args[0].startsWith(ERROR_002)) return;
    warn(...args);
  };
}
