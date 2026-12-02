/** Shown inside a stage when WebGL2 is not available (or a context could not be created). */
export function NoWebGL({ what }: { what: string }) {
  return (
    <div
      role="status"
      style={{
        display: 'grid',
        placeItems: 'center',
        textAlign: 'center',
        padding: 'var(--space-6)',
        inlineSize: '100%',
        blockSize: '100%',
        color: 'var(--stage-ink-muted)',
        fontSize: 'var(--text-sm)',
        lineHeight: 1.5,
      }}
    >
      <p style={{ margin: 0, maxInlineSize: '32rem' }}>
        {what} needs WebGL 2, which this browser or device does not provide. The controls, formulas and notes still work; try a current
        desktop browser with hardware acceleration enabled to see the picture.
      </p>
    </div>
  );
}

/** True when a WebGL2 context can be created (checked on a throw-away canvas, client only). */
export function hasWebGL2(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    const ok = !!gl;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return ok;
  } catch {
    return false;
  }
}
