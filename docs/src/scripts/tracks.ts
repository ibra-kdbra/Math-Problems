/**
 * Progress through the guided tracks, kept in this browser only (localStorage, one key for every track):
 * the "Mark as done" toggle and the "Next step" link of a step page, the ticks on a track's overview, the
 * "Continue" button and the "n of m done" notes. Every page works the same without storage.
 */
const KEY = 'mp-track-progress';

type Progress = Record<string, true>;

function read(): Progress {
  try {
    const raw = localStorage.getItem(KEY);
    const data = raw ? (JSON.parse(raw) as unknown) : {};
    return data && typeof data === 'object' ? (data as Progress) : {};
  } catch {
    return {};
  }
}

function write(progress: Progress): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(progress));
  } catch {
    // Storage unavailable (private window, blocked site data): progress lasts for this page only.
  }
}

function setDone(key: string, done: boolean): void {
  const progress = read();
  if (done) progress[key] = true;
  else delete progress[key];
  write(progress);
  paint();
}

function paint(): void {
  const progress = read();
  for (const el of document.querySelectorAll<HTMLElement>('[data-step-key]')) {
    const done = Boolean(progress[el.dataset.stepKey!]);
    el.toggleAttribute('data-done', done);
    el.querySelector<HTMLElement>('[data-done-label]')?.toggleAttribute('hidden', !done);
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-step-done]')) {
    const done = Boolean(progress[button.dataset.stepDone!]);
    button.setAttribute('aria-pressed', String(done));
    button.querySelector('[data-label-off]')?.toggleAttribute('hidden', done);
    button.querySelector('[data-label-on]')?.toggleAttribute('hidden', !done);
  }
  for (const note of document.querySelectorAll<HTMLElement>('[data-track-progress]')) {
    const track = note.dataset.trackProgress!;
    const total = Number(note.dataset.total);
    const done = Object.keys(progress).filter((k) => k.startsWith(`${track}/`)).length;
    note.textContent = (note.dataset.template ?? '{done} of {total} done')
      .replace('{done}', String(Math.min(done, total)))
      .replace('{total}', String(total));
    note.hidden = done === 0;
  }
  for (const link of document.querySelectorAll<HTMLAnchorElement>('[data-track-continue]')) {
    const steps = JSON.parse(link.dataset.steps ?? '[]') as { key: string; url: string }[];
    const done = steps.filter((s) => progress[s.key]).length;
    const nextStep = steps.find((s) => !progress[s.key]);
    if (done === 0) continue;
    link.href = (nextStep ?? steps[0])?.url ?? link.href;
    const label = link.querySelector('[data-label]');
    if (label) label.textContent = (nextStep ? link.dataset.labelContinue : link.dataset.labelReview) ?? label.textContent;
  }
}

document.addEventListener('click', (event) => {
  const target = event.target as Element | null;
  const toggle = target?.closest<HTMLButtonElement>('[data-step-done]');
  if (toggle) {
    setDone(toggle.dataset.stepDone!, toggle.getAttribute('aria-pressed') !== 'true');
    return;
  }
  // Going on to the next step counts the current one as done.
  const next = target?.closest<HTMLAnchorElement>('[data-step-next]');
  if (next) setDone(next.dataset.stepNext!, true);
});

paint();
