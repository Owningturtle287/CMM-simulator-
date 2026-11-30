import { savedPlan } from './inspection.js';
import { icon } from './icons.js';

const dataKey = 'accura.program-files.v1';
const legacyKey = 'accura.inspection.plan';
const root = 'programs';

export function programFilesLayout() {
  return `<dialog id="program-files" aria-labelledby="program-files-title">
    <div class="dialog-head"><h2 id="program-files-title">Program files</h2><button type="button" class="icon-button" id="files-close" aria-label="Close program files">${icon('cross')}</button></div>
    <div class="files-body">
      <div class="files-location"><label>Folder<select id="files-folder"></select></label>
        <button id="files-new-folder" type="button">New folder</button><button id="files-delete-folder" type="button">Delete folder</button></div>
      <form id="files-folder-form" hidden><label>Folder name<input id="files-folder-name" maxlength="64" required></label><button type="submit">Create</button></form>
      <label>Programs in this folder<select id="files-list" size="6"></select></label>
      <label>Program name<input id="files-name" maxlength="64"></label>
      <div class="files-actions">
        <button id="files-open" type="button">Open</button><button id="files-save" type="button">Save current</button>
        <button id="files-rename" type="button">Rename</button><button id="files-move" type="button">Move</button><button id="files-delete" type="button">Delete</button>
        <button id="files-export" type="button">Export</button><button id="files-import" type="button">Import</button>
        <input id="files-import-input" type="file" accept=".json,application/json" hidden>
      </div>
      <label id="files-move-area" hidden>Move to folder<select id="files-destination"></select></label>
    </div>
    <p id="files-status" role="status"></p>
  </dialog>`;
}

export function setupProgramFiles(openPlan, getPlan, saved) {
  const dialog = document.querySelector('#program-files');
  const $ = (key) => dialog.querySelector('#files-' + key);
  let data = { folders: [{ id: root, name: 'Programs' }], programs: [] };
  let folder = root,
    selected = '',
    moving = false;
  const say = (message) => {
    $('status').textContent = message;
  };
  try {
    const previous = JSON.parse(localStorage.getItem(dataKey));
    if (
      Array.isArray(previous?.folders) &&
      Array.isArray(previous?.programs) &&
      previous.folders.some((item) => item.id === root)
    )
      data = previous;
    else {
      const legacy = savedPlan(JSON.parse(localStorage.getItem(legacyKey)));
      if (legacy) {
        data.programs.push({ id: crypto.randomUUID(), folder: root, plan: legacy });
        localStorage.setItem(dataKey, JSON.stringify(data));
      }
    }
  } catch {}
  const record = () => data.programs.find((item) => item.id === selected);
  const name = () => $('name').value.trim();
  function saveData(next) {
    try {
      localStorage.setItem(dataKey, JSON.stringify(next));
      data = next;
      return true;
    } catch {
      say('This browser could not save the program folder.');
      return false;
    }
  }
  function render() {
    const entries = data.programs
      .filter((item) => item.folder === folder)
      .sort((a, b) => a.plan.name.localeCompare(b.plan.name));
    const choices = () =>
      [...data.folders].sort((a, b) => a.name.localeCompare(b.name)).map((item) => new Option(item.name, item.id));
    $('folder').replaceChildren(...choices());
    $('folder').value = folder;
    $('destination').replaceChildren(...choices());
    $('destination').value = folder;
    $('list').replaceChildren(...entries.map((item) => new Option(item.plan.name, item.id)));
    $('list').value = selected;
    const hasRecord = entries.some((item) => item.id === selected);
    for (const key of ['open', 'rename', 'move', 'delete', 'export']) $(key).disabled = !hasRecord;
    $('delete-folder').disabled = folder === root || entries.length > 0;
  }
  function existingName(title, id) {
    return data.programs.some(
      (item) => item.folder === folder && item.id !== id && item.plan.name.toLowerCase() === title.toLowerCase(),
    );
  }
  $('close').onclick = () => dialog.close();
  $('folder').onchange = () => {
    folder = $('folder').value;
    selected = '';
    moving = false;
    $('move-area').hidden = true;
    render();
  };
  $('list').onchange = () => {
    selected = $('list').value;
    $('name').value = record()?.plan.name ?? '';
    moving = false;
    $('move-area').hidden = true;
    render();
  };
  $('list').ondblclick = () => $('open').click();
  $('new-folder').onclick = () => {
    $('folder-form').hidden = !$('folder-form').hidden;
    if (!$('folder-form').hidden) $('folder-name').focus();
  };
  $('folder-form').onsubmit = (event) => {
    event.preventDefault();
    const name = $('folder-name').value.trim();
    if (!name || data.folders.some((item) => item.name.toLowerCase() === name.toLowerCase())) {
      say('Enter a unique folder name.');
      return;
    }
    const id = crypto.randomUUID();
    if (saveData({ ...data, folders: [...data.folders, { id, name }] })) {
      folder = id;
      selected = '';
      render();
      $('folder-form').hidden = true;
      $('folder-name').value = '';
      say(`Created ${name}.`);
    }
  };
  $('delete-folder').onclick = () => {
    if (
      folder === root ||
      data.programs.some((item) => item.folder === folder) ||
      !window.confirm('Delete this empty folder?')
    )
      return;
    if (saveData({ ...data, folders: data.folders.filter((item) => item.id !== folder) })) {
      folder = root;
      selected = '';
      render();
      say('Folder deleted.');
    }
  };
  $('open').onclick = () => {
    const item = record();
    if (item) {
      openPlan(savedPlan(item.plan), item.id);
      dialog.close();
    }
  };
  $('save').onclick = () => {
    const { plan, id: current } = getPlan();
    const title = name();
    if (!title) {
      say('Enter a program name.');
      return;
    }
    const original = data.programs.find((item) => item.id === current && item.folder === folder);
    const id = original?.id ?? crypto.randomUUID();
    if (existingName(title, id)) {
      say('That name is already in this folder.');
      return;
    }
    const next = savedPlan({ ...plan, name: title });
    if (
      !saveData({
        ...data,
        programs: [...data.programs.filter((item) => item.id !== id), { id, folder, plan: next }],
      })
    )
      return;
    selected = id;
    saved(id, title);
    render();
    say(`Saved ${title} in ${data.folders.find((item) => item.id === folder).name}.`);
  };
  $('rename').onclick = () => {
    const item = record(),
      title = name();
    if (!item || !title || existingName(title, item.id)) {
      say('Enter a unique program name.');
      return;
    }
    if (
      saveData({
        ...data,
        programs: data.programs.map((entry) =>
          entry !== item ? entry : { ...entry, plan: { ...item.plan, name: title } },
        ),
      })
    ) {
      if (getPlan().id === item.id) saved(item.id, title);
      render();
      say('Program renamed.');
    }
  };
  $('move').onclick = () => {
    moving = !moving;
    $('move-area').hidden = !moving;
    if (moving) $('destination').focus();
  };
  $('destination').onchange = () => {
    const item = record(),
      dest = $('destination').value;
    if (!item || dest === folder) return;
    if (
      data.programs.some(
        (entry) => entry.folder === dest && entry.plan.name.toLowerCase() === item.plan.name.toLowerCase(),
      )
    ) {
      say('A program with that name already exists there.');
      return;
    }
    if (
      saveData({
        ...data,
        programs: data.programs.map((entry) => (entry !== item ? entry : { ...entry, folder: dest })),
      })
    ) {
      folder = dest;
      moving = false;
      $('move-area').hidden = true;
      render();
      say('Program moved.');
    }
  };
  $('delete').onclick = () => {
    const item = record();
    if (!item || !window.confirm(`Delete ${item.plan.name}?`)) return;
    if (saveData({ ...data, programs: data.programs.filter((entry) => entry !== item) })) {
      selected = '';
      render();
      say('Program deleted.');
    }
  };
  $('export').onclick = () => {
    const item = record();
    if (!item) return;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(item.plan, null, 2)], { type: 'application/json' }));
    link.download = item.plan.name.replace(/[\\/:*?"<>|]/g, '_') + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  $('import').onclick = () => $('import-input').click();
  $('import-input').onchange = async () => {
    const file = $('import-input').files[0];
    $('import-input').value = '';
    if (!file) return;
    try {
      if (file.size > 1_000_000) throw Error();
      const plan = savedPlan(JSON.parse(await file.text()));
      if (!plan) throw Error();
      if (existingName(plan.name)) {
        say('That name is already in this folder.');
        return;
      }
      const id = crypto.randomUUID();
      if (saveData({ ...data, programs: [...data.programs, { id, folder, plan }] })) {
        selected = id;
        $('name').value = plan.name;
        render();
        say('Program imported.');
      }
    } catch {
      say('Choose a valid simulator program JSON file.');
    }
  };
  return {
    open(mode) {
      const { id, plan } = getPlan();
      const item = data.programs.find((entry) => entry.id === id);
      if (item) folder = item.folder;
      selected = item?.id ?? '';
      $('name').value = plan.name;
      moving = false;
      $('move-area').hidden = true;
      $('folder-form').hidden = true;
      $('save').hidden = mode === 'open';
      render();
      say('');
      dialog.showModal();
    },
  };
}
