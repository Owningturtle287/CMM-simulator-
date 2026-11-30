import { icon } from './icons.js';

export function setupNumberPad() {
  const dialog = document.createElement('dialog');
  dialog.id = 'number-pad';
  dialog.setAttribute('aria-labelledby', 'number-pad-title');
  const keys = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '±', '0', '.'];
  dialog.innerHTML = `<header><h2 id="number-pad-title">Enter value</h2>
    <button type="button" data-pad-key="cancel" aria-label="Cancel number entry">${icon('cross')}</button></header>
    <output aria-live="polite"></output><div class="number-pad-keys" role="group" aria-label="Numeric keys">
      ${keys.map(key => `<button type="button" data-pad-key="${key}"${key === '±' ? ' aria-label="Change sign"' : ''}>${key}</button>`).join('')}
    </div>
    <div class="number-pad-actions">
      <button type="button" data-pad-key="clear">Clear</button>
      <button type="button" data-pad-key="backspace" aria-label="Backspace">⌫</button>
      <button type="button" class="number-pad-done" data-pad-key="done" autofocus>Done</button>
    </div>
    <p class="number-pad-error" role="status" hidden></p>`;
  document.body.append(dialog);

  const title = dialog.querySelector('h2');
  const readout = dialog.querySelector('output');
  const error = dialog.querySelector('.number-pad-error');
  const selector = 'input[type=number]:enabled:not([readonly])';
  let field, original, draft, replace;
  function render() {
    readout.textContent = (draft || '—').replace('-', '−');
    readout.classList.toggle('replace-on-digit', replace);
  }
  function open(input) {
    if (dialog.open) return;
    field = input;
    original = draft = input.value;
    replace = true;
    title.textContent = input.getAttribute('aria-label') || input.labels?.[0]?.textContent.trim() || 'Enter value';
    error.hidden = true;
    render();
    dialog.showModal();
  }
  function write(value) {
    if (field.value === value) return;
    field.value = value;
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function validDraft() {
    const input = field.cloneNode();
    input.value = draft === '.' || draft === '-.' ? '' : draft.replace(/\.$/, '');
    if (draft && !input.value) return { error: 'Enter a complete number.' };
    if (!input.validity.valid) return { error: input.validationMessage };
    return { value: input.value };
  }
  function cancel() {
    if (field.isConnected) write(original);
    dialog.close();
  }
  function press(key) {
    if (key === 'cancel') return cancel();
    if (key === 'done') {
      const result = validDraft();
      if (result.error) {
        error.textContent = result.error;
        error.hidden = false;
        return;
      }
      write(result.value);
      if (field.value !== original) field.dispatchEvent(new Event('change', { bubbles: true }));
      dialog.close();
      return;
    }
    error.hidden = true;
    if (key === 'clear') draft = '';
    else if (key === 'backspace') draft = draft.slice(0, -1);
    else if (key === '-' && replace) draft = '-';
    else if (key === '-') draft = draft.startsWith('-') ? draft : '-' + draft;
    else if (key === '±') draft = draft.startsWith('-') ? draft.slice(1) : '-' + draft;
    else if (key === '.') {
      if (replace) draft = '';
      if (!draft.includes('.')) draft = (draft === '' || draft === '-' ? draft + '0' : draft) + '.';
    } else {
      if (replace) draft = '';
      draft += key;
    }
    replace = false;
    render();
    const result = validDraft();
    if (result.value && !draft.endsWith('.')) write(result.value);
  }
  dialog.addEventListener('click', event => {
    const button = event.target.closest('[data-pad-key]');
    if (button) press(button.dataset.padKey);
  });
  dialog.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = { Enter: 'done', Backspace: 'backspace', Delete: 'clear' }[event.key] ?? event.key;
    if (event.key === 'Enter' && event.target.matches('button:not([data-pad-key=done])')) return;
    if (!keys.includes(key) && !['-', 'done', 'backspace', 'clear'].includes(key)) return;
    event.preventDefault();
    press(key);
  });
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    cancel();
  });

  // Keep Safari from invoking its unsigned keyboard before the custom pad opens.
  document.addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch' && event.target.matches(selector)) {
      event.preventDefault();
      open(event.target);
    }
  }, true);
  document.addEventListener('click', event => {
    if (event.target.matches(selector)) open(event.target);
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || !event.target.matches(selector)) return;
    event.preventDefault();
    open(event.target);
  });

  const editingText = 'input:not([type=number]):not([type=range]):not([type=file]), textarea, [contenteditable=true]';
  document.addEventListener('contextmenu', event => {
    if (!event.target.closest(editingText)) event.preventDefault();
  });
  document.addEventListener('gesturestart', event => event.preventDefault(), { passive: false });
}
