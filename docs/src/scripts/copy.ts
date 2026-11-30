/** Copy buttons on code blocks. */
export function initCopyButtons() {
  document.addEventListener('click', async (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('.code-copy');
    if (!button) return;
    const code = button.closest('.code-block')?.querySelector('pre');
    if (!code) return;
    const text = button.querySelector('.code-copy__text');
    const original = text?.textContent ?? '';
    try {
      await navigator.clipboard.writeText(code.innerText.replace(/\n$/, ''));
      button.dataset.state = 'copied';
      if (text) text.textContent = button.dataset.copiedLabel ?? 'Copied';
    } catch {
      button.dataset.state = 'error';
    }
    window.setTimeout(() => {
      delete button.dataset.state;
      if (text) text.textContent = original;
    }, 1600);
  });
}
