import { icon } from './icons.js';

export function inspectionContextLayout() {
  return `<dialog id="inspection-context" aria-labelledby="inspection-context-title">
    <header><h2 id="inspection-context-title"></h2>
      <button type="button" aria-label="Close item actions">${icon('cross')}</button>
    </header>
    <div id="inspection-context-actions" aria-label="Item actions"></div>
    <p id="inspection-context-feedback" role="status" hidden></p>
  </dialog>`;
}

export function setupInspectionContext(tree, itemsForRow, select) {
  const dialog = document.querySelector('#inspection-context');
  const title = dialog.querySelector('h2');
  const actions = dialog.querySelector('#inspection-context-actions');
  const feedback = dialog.querySelector('#inspection-context-feedback');
  const rowFor = event => event.target.closest('[aria-controls=inspection-context]');
  let touchedRow, previousRow, previousTap = 0;

  function open(row) {
    if (!row || dialog.open) return;
    const item = itemsForRow(row);
    if (!item) return;
    select(row);
    title.textContent = item.name;
    feedback.hidden = true;
    actions.replaceChildren();
    for (const { label, run, report, disabled, destructive } of item.actions) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.disabled = Boolean(disabled);
      if (destructive) button.dataset.destructive = '';
      button.addEventListener('click', () => {
        if (report) {
          feedback.textContent = report();
          feedback.hidden = false;
          return;
        }
        dialog.close();
        run();
      });
      actions.append(button);
    }
    dialog.showModal();
    actions.querySelector('button:enabled')?.focus();
  }

  dialog.querySelector('header button').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  });
  tree.addEventListener('pointerdown', event => {
    touchedRow = event.pointerType === 'touch' ? rowFor(event) : null;
  });
  tree.addEventListener('click', event => {
    const row = rowFor(event);
    if (!row) return;
    select(row);
    if (event.detail === 0 && touchedRow !== row) return open(row);
    if (touchedRow === row) {
      touchedRow = null;
      const now = performance.now();
      if (previousRow === row && now - previousTap < 420) {
        previousRow = null;
        open(row);
      } else {
        previousRow = row;
        previousTap = now;
      }
    }
  });
  tree.addEventListener('dblclick', event => {
    const row = rowFor(event);
    if (row) { event.preventDefault(); open(row); }
  });
  tree.addEventListener('contextmenu', event => {
    const row = rowFor(event);
    if (row) { event.preventDefault(); open(row); }
  });
  tree.addEventListener('keydown', event => {
    const row = rowFor(event);
    if (row && (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey))) {
      event.preventDefault();
      open(row);
    }
  });
}
