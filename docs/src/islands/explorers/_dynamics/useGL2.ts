import { useEffect, useRef, useState, type RefObject } from 'react';
import { getGL2 } from './gl';

export interface GLRenderer {
  dispose: () => void;
}

export type GLStatus = 'pending' | 'ready' | 'unsupported' | 'failed';

/**
 * Creates a WebGL2 context on the canvas and a renderer for it (`create` builds programs and
 * buffers), disposes everything on unmount and rebuilds after a lost context. Returns the renderer
 * through a ref (always current inside animation callbacks) and a status for the UI; `version`
 * changes whenever a new renderer was made, so effects can redraw.
 */
export function useGL2<R extends GLRenderer>(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  create: (gl: WebGL2RenderingContext, canvas: HTMLCanvasElement) => R,
  attributes?: WebGLContextAttributes,
) {
  const rendererRef = useRef<R | null>(null);
  const glRef = useRef<WebGL2RenderingContext | null>(null);
  const createRef = useRef(create);
  createRef.current = create;
  const [status, setStatus] = useState<GLStatus>('pending');
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const gl = getGL2(canvas, attributes);
    if (!gl) {
      setStatus('unsupported');
      return;
    }
    glRef.current = gl;
    const build = () => {
      try {
        rendererRef.current = createRef.current(gl, canvas);
        setStatus('ready');
        setVersion((v) => v + 1);
      } catch (error) {
        console.warn('WebGL setup failed', error);
        rendererRef.current = null;
        setStatus('failed');
      }
    };
    const onLost = (event: Event) => {
      event.preventDefault();
      rendererRef.current = null;
      setStatus('pending');
    };
    const onRestored = () => build();
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);
    build();
    return () => {
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      try {
        rendererRef.current?.dispose();
      } catch {
        /* the context may already be gone */
      }
      rendererRef.current = null;
      glRef.current = null;
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    };
    // The attributes are fixed for the lifetime of the canvas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvasRef]);

  return { rendererRef, glRef, status, version };
}

export const NO_WEBGL = 'WebGL 2 is not available in this browser, so this explorer cannot draw. The mathematics below still applies.';
