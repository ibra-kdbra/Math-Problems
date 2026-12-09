import { useEffect, useId, useRef, useState } from 'react';
import { Button } from './Button';
import { shareLink, type ShareRegistry } from './share';
import styles from './share.module.css';

export interface SharePopoverProps {
  share: ShareRegistry;
  /** The button that opened it: focus returns there, and a click on it is not a click outside. */
  opener: HTMLElement | null;
  onClose: () => void;
}

async function copy(text: string, field: HTMLInputElement | HTMLTextAreaElement | null): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // No clipboard access (an embedded view, an older browser): select the text so a key press copies it.
    field?.focus();
    field?.select();
    return false;
  }
}

/** Selects the whole text but keeps its start in view (a long link otherwise shows only its tail). */
function selectAll(field: HTMLInputElement | HTMLTextAreaElement | null) {
  if (!field) return;
  field.select();
  field.scrollLeft = 0;
  field.scrollTop = 0;
}

/**
 * "Share this view": the link to the explorer as it is now (on its page) and an embed code for slides and
 * course sites (its embed page in an iframe). The values are read when it opens. A small non-modal dialog over
 * the stage: Esc or the close button shuts it and focus returns to the Share button.
 */
export function SharePopover({ share, opener, onClose }: SharePopoverProps) {
  const id = useId();
  const box = useRef<HTMLDivElement | null>(null);
  const linkField = useRef<HTMLInputElement | null>(null);
  const embedField = useRef<HTMLTextAreaElement | null>(null);
  const [link] = useState(() => shareLink(share, 'page'));
  const [embed] = useState(() => {
    const src = shareLink(share, 'embed').replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    const title = share.title.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    return `<iframe src="${src}" title="${title}" width="100%" height="720" style="border:0" loading="lazy" allow="fullscreen" allowfullscreen></iframe>`;
  });
  const [status, setStatus] = useState('');
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const close = () => {
    onClose();
    opener?.focus();
  };

  useEffect(() => {
    linkField.current?.focus();
    selectAll(linkField.current);
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Node;
      if (box.current?.contains(target) || opener?.contains(target)) return;
      onClose();
    };
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [onClose, opener]);

  return (
    <div
      ref={box}
      className={styles.popover}
      role="dialog"
      aria-labelledby={`${id}-title`}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          // Esc closes this dialog only, not a full-screen workbench around it.
          e.preventDefault();
          e.stopPropagation();
          close();
        }
      }}
    >
      <div className={styles.head}>
        <p id={`${id}-title`} className={styles.title}>
          Share this view
        </p>
        <Button size="sm" variant="ghost" icon="close" label="Close" onClick={close} />
      </div>
      <label className={styles.label} htmlFor={`${id}-link`}>
        Link
      </label>
      <div className={styles.row}>
        <input ref={linkField} id={`${id}-link`} className={styles.field} type="text" readOnly value={link} onFocus={(e) => selectAll(e.currentTarget)} data-share-link />
        <Button size="sm" onClick={async () => setStatus((await copy(link, linkField.current)) ? 'Link copied.' : 'Link selected: press Ctrl+C or ⌘C to copy it.')}>
          Copy link
        </Button>
      </div>
      <label className={styles.label} htmlFor={`${id}-embed`}>
        Embed in a page or slides
      </label>
      <div className={styles.row}>
        <textarea ref={embedField} id={`${id}-embed`} className={styles.field} rows={3} readOnly value={embed} onFocus={(e) => selectAll(e.currentTarget)} data-share-embed />
        <Button size="sm" onClick={async () => setStatus((await copy(embed, embedField.current)) ? 'Embed code copied.' : 'Code selected: press Ctrl+C or ⌘C to copy it.')}>
          Copy code
        </Button>
      </div>
      <div className={styles.foot}>
        <p className={styles.status} role="status">
          {status}
        </p>
        {canShare && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              navigator.share({ title: share.title, url: link }).catch(() => undefined);
            }}
          >
            Share…
          </Button>
        )}
      </div>
    </div>
  );
}
