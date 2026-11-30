import { ui } from './ui';

/** Album image viewer on <dialog> (keyboard operable, focus restored) and lazy-playing videos. */
export function initLightbox() {
  const buttons = document.querySelectorAll<HTMLButtonElement>('.album__open');
  if (!buttons.length) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'lightbox';
  dialog.setAttribute('aria-label', ui('album.dialog', 'Image viewer'));
  dialog.innerHTML =
    '<form method="dialog" class="lightbox__bar"><button class="lightbox__close" value="close"><span aria-hidden="true">✕</span></button></form><img class="lightbox__img" alt="" /><p class="lightbox__caption"></p>';
  dialog.querySelector('.lightbox__close')!.setAttribute('aria-label', ui('album.close', 'Close'));
  document.body.append(dialog);
  const img = dialog.querySelector('img')!;
  const caption = dialog.querySelector('.lightbox__caption')!;
  let opener: HTMLElement | null = null;

  for (const button of buttons) {
    button.addEventListener('click', () => {
      opener = button;
      img.src = button.dataset.full ?? '';
      img.alt = button.dataset.alt ?? '';
      caption.textContent = button.dataset.alt ?? '';
      dialog.showModal();
    });
  }
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog || e.target === img) dialog.close();
  });
  dialog.addEventListener('close', () => {
    img.removeAttribute('src');
    opener?.focus();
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
