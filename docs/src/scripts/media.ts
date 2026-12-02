import { ui } from './ui';

/**
 * Album image viewer on <dialog>: opens on a picture, steps through that album with the arrow keys, the
 * buttons or a horizontal swipe, shows "n of total" and the picture's caption, preloads the neighbours,
 * and on close returns focus to the picture last shown. Keyboard operable; motion follows the user's
 * reduced-motion setting (the fade is CSS, see base.css).
 */
export function initLightbox() {
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('.album__open')];
  if (!buttons.length) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'lightbox';
  dialog.setAttribute('aria-label', ui('album.dialog', 'Image viewer'));
  dialog.innerHTML =
    '<div class="lightbox__bar"><span class="lightbox__count" aria-live="polite"></span>' +
    '<form method="dialog"><button class="lightbox__close" value="close"><span aria-hidden="true">✕</span></button></form></div>' +
    '<div class="lightbox__stage">' +
    '<button type="button" class="lightbox__nav lightbox__prev"><span aria-hidden="true">‹</span></button>' +
    '<img class="lightbox__img" alt="" decoding="async" />' +
    '<button type="button" class="lightbox__nav lightbox__next"><span aria-hidden="true">›</span></button>' +
    '</div><p class="lightbox__caption"></p>';
  dialog.querySelector('.lightbox__close')!.setAttribute('aria-label', ui('album.close', 'Close'));
  const prev = dialog.querySelector<HTMLButtonElement>('.lightbox__prev')!;
  const next = dialog.querySelector<HTMLButtonElement>('.lightbox__next')!;
  prev.setAttribute('aria-label', ui('album.prev', 'Previous picture'));
  next.setAttribute('aria-label', ui('album.next', 'Next picture'));
  document.body.append(dialog);
  const img = dialog.querySelector<HTMLImageElement>('.lightbox__img')!;
  const caption = dialog.querySelector<HTMLElement>('.lightbox__caption')!;
  const count = dialog.querySelector<HTMLElement>('.lightbox__count')!;

  let list: HTMLButtonElement[] = [];
  let index = 0;

  const preload = (b: HTMLButtonElement | undefined) => {
    if (b?.dataset.full) new Image().src = b.dataset.full;
  };

  const show = (i: number) => {
    index = (i + list.length) % list.length;
    const b = list[index]!;
    img.classList.add('is-loading');
    if (b.dataset.width && b.dataset.height) {
      img.width = Number(b.dataset.width);
      img.height = Number(b.dataset.height);
    }
    img.src = b.dataset.full ?? '';
    img.alt = b.dataset.alt ?? '';
    caption.textContent = b.dataset.caption || b.dataset.alt || '';
    const many = list.length > 1;
    prev.hidden = !many;
    next.hidden = !many;
    count.textContent = many
      ? ui('album.count', '{n} of {total}').replace('{n}', String(index + 1)).replace('{total}', String(list.length))
      : '';
    if (many) {
      preload(list[(index + 1) % list.length]);
      preload(list[(index - 1 + list.length) % list.length]);
    }
  };

  img.addEventListener('load', () => img.classList.remove('is-loading'));
  img.addEventListener('error', () => img.classList.remove('is-loading'));

  for (const button of buttons) {
    button.addEventListener('click', () => {
      const album = button.closest('[data-album]');
      list = album ? [...album.querySelectorAll<HTMLButtonElement>('.album__open')] : [button];
      show(list.indexOf(button));
      dialog.showModal();
    });
  }
  prev.addEventListener('click', () => show(index - 1));
  next.addEventListener('click', () => show(index + 1));
  dialog.addEventListener('keydown', (e) => {
    if (list.length < 2) return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      show(index + 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      show(index - 1);
    }
  });

  // A horizontal swipe on the picture steps; a tap on the backdrop closes.
  let startX: number | null = null;
  img.addEventListener('pointerdown', (e) => {
    startX = e.clientX;
  });
  img.addEventListener('pointerup', (e) => {
    if (startX === null) return;
    const dx = e.clientX - startX;
    startX = null;
    if (list.length > 1 && Math.abs(dx) > 40) show(dx < 0 ? index + 1 : index - 1);
  });
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => {
    img.removeAttribute('src');
    list[index]?.focus();
  });
}

export function initVideos() {
  const videos = document.querySelectorAll<HTMLVideoElement>('video[data-autoplay]');
  if (!videos.length) return;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const video = entry.target as HTMLVideoElement;
        if (entry.isIntersecting && !reduce.matches && !video.dataset.userPaused) {
          video.play().catch(() => undefined);
        } else if (!entry.isIntersecting) {
          video.pause();
        }
      }
    },
    { rootMargin: '120px' },
  );
  for (const video of videos) {
    video.addEventListener('pause', () => {
      if (video.getBoundingClientRect().top < window.innerHeight && video.getBoundingClientRect().bottom > 0) {
        video.dataset.userPaused = '1';
      }
    });
    video.addEventListener('play', () => delete video.dataset.userPaused);
    observer.observe(video);
  }
}
