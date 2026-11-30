'use strict';

const icons = {
  search: 'M20 20l-4-4m2-5a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z',
  plus: 'M12 5v14M5 12h14',
  filter: 'M4 6h16M7 12h10M10 18h4',
  back: 'm15 6-6 6 6 6',
  check: 'm5 12 5 5 9-10',
  chevron: 'm6 9 6 6 6-6',
  tag: 'M3 5a2 2 0 0 1 2-2h6l10 10-8 8L3 11zM7 7h.01',
  close: 'M6 6l12 12M18 6 6 18',
  save: 'm5 12 5 5 9-10',
  edit: 'M4 20h4L19 9l-4-4L4 16z',
  remove: 'M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3',
};
const purposes = ['All', 'Personal', 'Income costs'];
const catalogs = {
  categories: {
    title: 'Categories', singular: 'category', typeTitle: 'Category types',
    initial: ['Regular', 'Long Term', 'Regular Fix'],
    rows: [
      ['Groceries', 0, 'Personal', 'G'], ['Subscriptions', 2, 'Personal', 'S'],
      ['Home renovation', 1, 'Personal', 'H'], ['Software', 2, 'Income costs', 'S'],
      ['Equipment', 1, 'Income costs', 'E'], ['Transport', 0, 'Personal', 'T'],
      ['Old subscriptions', 2, 'Personal', 'O', true],
    ],
  },
  accounts: {
    title: 'Accounts', singular: 'account', typeTitle: 'Account types',
    initial: ['Spending', 'Business', 'Loans', 'Reserve'],
    rows: [
      ['Cash', 0, '', 'C'], ['Daily card', 0, '', 'D'], ['Studio', 1, '', 'S'],
      ['Car loan', 2, '', 'C'], ['Emergency fund', 3, '', 'E'], ['Savings', 3, '', 'S'],
      ['Old card', 0, '', 'O', true],
    ],
  },
};

const params = new URLSearchParams(location.search);
let frame = params.get('viewport') === 'desktop' ? 'desktop' : 'phone';
const capture = ['filters', 'entity', 'manager', 'summary'].includes(params.get('screen'))
  ? params.get('screen')
  : null;
if (capture) document.documentElement.classList.add('export');
let theme = ['dark', 'light'].includes(params.get('theme'))
  ? params.get('theme')
  : (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
function updateFrame() {
  document.documentElement.dataset.viewport = frame;
  document.documentElement.dataset.theme = theme;
  document.querySelectorAll('[data-viewport-choice]').forEach((tab) =>
    tab.setAttribute('aria-pressed', String(tab.dataset.viewportChoice === frame)),
  );
  document.querySelectorAll('[data-theme-choice]').forEach((tab) =>
    tab.setAttribute('aria-pressed', String(tab.dataset.themeChoice === theme)),
  );
}
updateFrame();

const screens = [...document.querySelectorAll('.preview')].map((root) => ({
  root,
  views: Object.fromEntries(Object.entries(catalogs).map(([key, config]) => [key, {
    config,
    types: config.initial.map((name, id) => ({ id, name })),
    rows: config.rows.map(([name, type, purpose, mark, deleted = false]) => ({ name, type, purpose, mark, deleted })),
    chosen: new Set(root.dataset.entry === 'filters' ? [2] : []),
    purpose: root.dataset.entry === 'filters' && key === 'categories' ? 'Personal' : 'All',
    deleted: false, search: '', panel: root.dataset.entry,
    edit: null, returnTo: '',
    draftName: key === 'categories' ? 'Insurance' : 'Travel card',
    draftPurpose: 'Personal', draftCurrency: 'USD', draftType: 0,
    typeMenu: root.dataset.entry === 'entity',
  }])),
}));
let page = params.get('catalog') === 'accounts' ? 'accounts' : 'categories';
if (capture) {
  const initial = capture === 'entity' ? 'entity' : 'filters';
  screens.forEach((screen) => {
    if (screen.root.dataset.entry !== initial) {
      screen.root.parentElement.hidden = true;
      return;
    }
    const view = screen.views[page];
    view.panel = capture === 'summary' ? '' : capture;
    if (capture === 'manager') {
      view.returnTo = 'filters';
      view.edit = 'new';
    }
    if (capture === 'filters' || capture === 'summary') {
      view.deleted = true;
      if (page === 'accounts') view.chosen = new Set([0]);
    }
  });
}
function escape(value) {
  return String(value).replace(/[&<>"']/g, (character) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
}

function icon(name, className = 'typeIcon') {
  return `<svg viewBox="0 0 24 24" class="${className}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[name]}"></path></svg>`;
}

function action(name, label, symbol, className = '') {
  return `<button class="rowAction ${className}" type="button" data-action="${name}" aria-label="${escape(label)}" title="${escape(label)}">${icon(symbol)}</button>`;
}

function matchingRows(view) {
  const query = view.search.trim().toLowerCase();
  const rows = view.rows.filter((row) => row.deleted === view.deleted &&
    row.name.toLowerCase().includes(query) &&
    (!view.chosen.size || view.chosen.has(row.type)) &&
    (view.purpose === 'All' || view.purpose === row.purpose));
  return rows;
}

function results(view) {
  return matchingRows(view).map((row) => `<li><span class="mark${row.purpose === 'Income costs' ? ' cost' : ''}" aria-hidden="true">${escape(row.mark)}</span>
    <span class="rowIdentity">${row.deleted ? `<s>${escape(row.name)}</s>` : escape(row.name)}<span class="defaultLabel">${escape(view.types.find((type) => type.id === row.type)?.name ?? '')}</span></span></li>`).join('') ||
    `<li class="empty">No matching ${view.config.title.toLowerCase()}</li>`;
}

function filterPanel(view, unique) {
  return `<div class="filterGroup" ${page === 'accounts' ? 'hidden' : ''}><h4>Purpose</h4>
    <div class="purposeOptions" role="group" aria-label="Purpose">${purposes.map((purpose, index) =>
      `<label class="purposeOption"><input type="radio" name="purpose-${unique}" value="${index}" ${view.purpose === purpose ? 'checked' : ''}>${purpose}</label>`
    ).join('')}</div>
  </div>
  <div class="filterGroup"><h4>Type</h4>
    <fieldset class="segment checks" aria-label="Type">${view.types.map((type) =>
      `<label class="check"><input class="checkbox" type="checkbox" name="filterType" value="${type.id}" ${view.chosen.has(type.id) ? 'checked' : ''}>${escape(type.name)}</label>`
    ).join('')}</fieldset>
    <button class="textAction filterManage" type="button" data-action="manager">${icon('tag')} Manage types</button>
  </div>
  <label class="toggle deletedToggle"><input class="switch" type="checkbox" role="switch" name="deleted" ${view.deleted ? 'checked' : ''}>Deleted</label>`;
}

function inlineEditor(value = '') {
  return `<form class="rename" data-editor novalidate><label>Type name<input class="renameField" name="typeName" value="${escape(value)}" maxlength="50" autocomplete="off" placeholder="Type name"></label>
    <button class="rowAction save" type="submit" aria-label="Save type" title="Save type">${icon('save')}</button>
    ${action('cancel', 'Cancel', 'close')}<p class="fieldError" role="alert" hidden></p>
  </form>`;
}

function managerPanel(view) {
  return `<ul class="list settingsList">${view.types.map((type) =>
    `<li class="row">${view.edit === type.id ? inlineEditor(type.name) :
      `<span class="rowIdentity">${escape(type.name)}${type.id === 0 ? '<span class="defaultLabel">Default</span>' : ''}</span>
       <div class="actions">${action('edit-' + type.id, 'Rename ' + type.name, 'edit')}${type.id === 0 ? '' : action('remove-' + type.id, 'Delete ' + type.name, 'remove', 'danger')}</div>`
    }</li>`
  ).join('')}</ul>
  ${view.edit === 'new' ? inlineEditor() :
    `<button class="textAction addType" type="button" data-action="add">${icon('plus')} New type</button>`}`;
}

function entityPanel(view, unique) {
  const entityType = view.types.find((type) => type.id === view.draftType);
  const pickerId = unique + '-type-picker';
  const options = (choices, selected) => choices.map((choice) =>
    `<option${choice === selected ? ' selected' : ''}>${escape(choice)}</option>`
  ).join('');
  return `<form class="entityForm">
    <label>Name<input class="renameField" name="entityName" value="${escape(view.draftName)}" required></label>
    ${page === 'categories'
      ? `<label>Purpose<select class="renameField" name="entityPurpose">${options(purposes.slice(1), view.draftPurpose)}</select></label>`
      : `<label>Currency<select class="renameField" name="entityCurrency">${options(['USD', 'EUR', 'HUF'], view.draftCurrency)}</select></label>`}
    <div class="formType">
      <label for="${pickerId}">Type</label>
      <button class="renameField typePicker" id="${pickerId}" type="button" data-action="type-options" aria-expanded="${view.typeMenu}">
        ${escape(entityType.name)}${icon('chevron')}
      </button>
      ${view.typeMenu ? `<div class="typeOptions" role="group" aria-label="Type options">
        ${view.types.map((type) => `<button class="typeOption" type="button" data-action="select-${type.id}" aria-pressed="${view.draftType === type.id}">
          ${escape(type.name)}${view.draftType === type.id ? icon('check') : ''}
        </button>`).join('')}
        <button class="typeOption manageOption" type="button" data-action="manager">${icon('tag')} Manage types</button>
      </div>` : ''}
    </div>
    <button class="newButton" type="submit">Create ${view.config.singular}</button>
  </form>`;
}

function panel(view, unique) {
  if (!view.panel) return '';
  const title = { filters: 'Filters', manager: view.config.typeTitle, entity: 'New ' + view.config.singular }[view.panel];
  const hasFilter = view.chosen.size > 0 || view.purpose !== 'All' || view.deleted;
  const total = matchingRows(view).length;
  return `<div class="layer layer-${view.panel}"><div class="sheet" role="dialog" aria-label="${title}">
    <header class="sheetHeader">
      ${view.panel === 'manager' ? action('close', view.returnTo === 'filters' ? 'Back to filters' : 'Back to creation form', 'back') : ''}
      <h3>${title}</h3>
      ${view.panel === 'filters' ? `<button class="textAction" type="button" data-action="clear" ${hasFilter ? '' : 'disabled'}>Clear</button>` : ''}
      ${view.panel === 'manager' ? '' : action('close', 'Close ' + title.toLowerCase(), 'close', 'panelClose')}
    </header>
    ${view.panel === 'filters' ? filterPanel(view, unique) : view.panel === 'manager' ? managerPanel(view) : entityPanel(view, unique)}
    ${view.panel === 'filters' ? `<button class="showResults" type="button" data-action="close">Show ${total} ${total === 1 ? view.config.singular : view.config.title.toLowerCase()}</button>` : ''}
  </div></div>`;
}

function render(screen, focus) {
  const view = screen.views[page];
  const count = view.chosen.size + (view.purpose !== 'All' ? 1 : 0) + Number(view.deleted);
  const labels = [
    view.purpose === 'All' ? '' : view.purpose,
    view.types.filter((type) => view.chosen.has(type.id)).map((type) => type.name).join(', '),
    view.deleted ? 'Deleted' : '',
  ].filter(Boolean).join(' · ');
  const unique = screen.root.id;
  screen.root.innerHTML = `<div class="catalog" ${view.panel && (view.panel !== 'filters' || frame === 'phone') ? 'inert' : ''}>
    <header class="catalogHeader"><h3>${view.config.title}</h3><div class="actionsRow">
      <label class="searchField">${icon('search', 'searchIcon')}<input class="searchInput" type="search" name="search" aria-label="Search ${page}" placeholder="Search" value="${escape(view.search)}"></label>
      <button class="${count ? 'activeButton' : 'filterButton'}" type="button" data-action="filters" aria-label="Filters" aria-expanded="${view.panel === 'filters'}">${icon('filter', 'filterIcon')} <span class="filterLabel">Filters</span>${count ? `<span class="filterBadge">${count}</span>` : ''}</button>
      <button class="newButton" type="button" data-action="entity">${icon('plus', 'newIcon')} New</button>
    </div></header>
    ${count ? `<div class="filterSummary">
      <button type="button" data-action="filters" aria-label="Edit filters: ${escape(labels)}">${escape(labels)}</button>
      <button type="button" data-action="clear-summary">Clear</button>
    </div>` : ''}
    <ul class="catalogRows" aria-label="Results">${results(view)}</ul></div>${panel(view, unique)}`;
  if (focus) screen.root.querySelector(focus)?.focus({ preventScroll: true });
}

function closePanel(screen, view) {
  const previous = view.panel;
  view.panel = '';
  view.edit = null;
  if (previous === 'manager') {
    view.panel = view.returnTo;
    view.returnTo = '';
    render(screen, view.panel === 'filters' ? '[data-action=manager]' : '[data-action=type-options]');
    return;
  }
  view.typeMenu = false;
  render(screen, `[data-action="${previous}"]`);
}

for (const screen of screens) {
  screen.root.addEventListener('click', (event) => {
    const view = screen.views[page];
    if (event.target.classList.contains('layer')) {
      closePanel(screen, view);
      return;
    }
    const name = event.target.closest('button')?.dataset.action;
    if (name === 'type-options') {
      view.typeMenu = !view.typeMenu;
      render(screen, view.typeMenu ? `[data-action=select-${view.draftType}]` : '[data-action=type-options]');
    } else if (name?.startsWith('select-')) {
      view.draftType = Number(name.slice(7));
      view.typeMenu = false;
      render(screen, '[data-action=type-options]');
    } else if (['filters', 'manager', 'entity'].includes(name)) {
      if (name === 'manager') view.returnTo = view.panel;
      view.typeMenu = false;
      view.panel = name;
      render(screen, '[data-action=close]');
    } else if (name === 'close') {
      closePanel(screen, view);
    } else if (name === 'clear' || name === 'clear-summary') {
      view.chosen.clear();
      view.purpose = 'All';
      view.deleted = false;
      const focus = name === 'clear-summary' ? '[data-action=filters]'
        : frame === 'desktop' ? '[name=deleted]' : '.panelClose';
      render(screen, focus);
    } else if (name === 'add' || name?.startsWith('edit-')) {
      view.edit = name === 'add' ? 'new' : Number(name.slice(5));
      render(screen, '[name=typeName]');
    } else if (name === 'cancel') {
      const prior = view.edit;
      view.edit = null;
      render(screen, prior === 'new' ? '[data-action=add]' : `[data-action=edit-${prior}]`);
    } else if (name?.startsWith('remove-')) {
      const id = Number(name.slice(7));
      view.types = view.types.filter((type) => type.id !== id);
      view.chosen.delete(id);
      if (view.draftType === id) view.draftType = 0;
      view.rows.forEach((row) => { if (row.type === id) row.type = 0; });
      view.edit = null;
      render(screen, '[data-action=add]');
    }
  });
  screen.root.addEventListener('keydown', (event) => {
    const view = screen.views[page];
    if (event.key !== 'Escape') return;
    if (view.typeMenu && view.panel === 'entity') {
      view.typeMenu = false;
      render(screen, '[data-action=type-options]');
      return;
    }
    if (!view.panel) return;
    if (view.edit !== null) screen.root.querySelector('[data-action=cancel]').click();
    else closePanel(screen, view);
  });
  screen.root.addEventListener('input', (event) => {
    const view = screen.views[page];
    if (event.target.name === 'entityName') view.draftName = event.target.value;
    if (event.target.name === 'search') {
      view.search = event.target.value;
      screen.root.querySelector('.catalogRows').innerHTML = results(view);
      const show = screen.root.querySelector('.showResults');
      if (show) {
        const total = matchingRows(view).length;
        show.textContent = 'Show ' + total + ' ' +
          (total === 1 ? view.config.singular : view.config.title.toLowerCase());
      }
    }
  });
  screen.root.addEventListener('change', (event) => {
    const view = screen.views[page];
    const { name, value, checked } = event.target;
    const index = Number(value);
    if (name === 'entityPurpose') {
      view.draftPurpose = value;
      return;
    }
    if (name === 'entityCurrency') {
      view.draftCurrency = value;
      return;
    }
    if (name === 'deleted') view.deleted = checked;
    else if (name.startsWith('purpose-')) view.purpose = purposes[index];
    else if (name === 'filterType') {
      if (checked) view.chosen.add(index);
      else view.chosen.delete(index);
    } else return;
    render(screen, name === 'deleted' ? '[name=deleted]' : `[name=${name}][value="${index}"]`);
  });
  screen.root.addEventListener('submit', (event) => {
    event.preventDefault();
    const view = screen.views[page];
    const form = event.target;
    if (!form.hasAttribute('data-editor')) {
      const name = view.draftName.trim();
      if (name) {
        view.rows.unshift({ name, type: view.draftType, purpose: page === 'categories' ? view.draftPurpose : '', mark: name[0], deleted: false });
        view.draftName = '';
        closePanel(screen, view);
      }
      return;
    }
    const input = form.elements.typeName;
    const name = input.value.trim();
    if (!name || view.types.some((type) => type.id !== view.edit && type.name.toLowerCase() === name.toLowerCase())) {
      const error = form.querySelector('[role=alert]');
      error.textContent = name ? 'A type with this name already exists.' : 'Enter a type name.';
      error.hidden = false;
      input.setAttribute('aria-invalid', 'true');
      input.focus();
      return;
    }
    const editing = view.edit;
    if (editing === 'new') {
      const id = Math.max(...view.types.map((type) => type.id)) + 1;
      view.types.push({ id, name });
      if (view.returnTo === 'entity') view.draftType = id;
    } else view.types.find((type) => type.id === editing).name = name;
    view.edit = null;
    render(screen, editing === 'new' ? '[data-action=add]' : `[data-action=edit-${editing}]`);
  });
  render(screen);
}

document.querySelectorAll('[data-page]').forEach((button) => button.addEventListener('click', () => {
  page = button.dataset.page;
  document.querySelectorAll('[data-page]').forEach((tab) => tab.setAttribute('aria-pressed', String(tab === button)));
  for (const screen of screens) {
    const view = screen.views[page];
    view.panel = screen.root.dataset.entry;
    view.edit = null;
    view.returnTo = '';
    view.typeMenu = view.panel === 'entity';
    render(screen);
  }
}));


document.querySelectorAll('[data-viewport-choice], [data-theme-choice]').forEach((button) => {
  button.addEventListener('click', () => {
    frame = button.dataset.viewportChoice ?? frame;
    theme = button.dataset.themeChoice ?? theme;
    updateFrame();
    screens.forEach((screen) => render(screen));
  });
});
document.querySelectorAll('[data-page]').forEach((tab) =>
  tab.setAttribute('aria-pressed', String(tab.dataset.page === page)),
);
