import { createContext, useContext } from 'react';

/** What an <ExplorerFrame> offers to the kit components inside it (Stage, Transport). */
export interface FrameContextValue {
  /** True while the frame fills the viewport (the full-screen workbench). */
  workbench: boolean;
  /** Enter or leave the workbench; pass the button that was used so focus can return to it. */
  toggleWorkbench: (opener?: HTMLElement | null) => void;
}

export const FrameContext = createContext<FrameContextValue | null>(null);

/** The surrounding frame, or null when a component is used on its own. */
export function useFrame(): FrameContextValue | null {
  return useContext(FrameContext);
}

/** True inside the floating dock over the stage, where controls take the stage's ink. */
export const DockContext = createContext(false);
