import { EVENTS, KEYS, KINDS, META, ORIGINS, SCOPES, UI, WARNINGS } from '/text.js';

const $ = (selector) => document.querySelector(selector);
const params = new URLSearchParams(location.search);
const state = { items: null, problems: [], query: params.get('q') ?? '', scope: params.get('show') ?? 'all',
  view: (params.get('view') ?? localStorage.getItem('view')) === 'project' ? 'project' : 'type',
  hideClaude: (params.get('claude') ?? localStorage.getItem('claude')) === 'hide',
  live: false, changedAt: 0, detail: null, changed: new Set(), section: '', pinned: false };

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false && c !== ''));
  return el;
}

const isSlash = (item) => item.kind === 'skill' || item.kind === 'command';
const pluginName = (item) => item.source.replace(/ \(.*\)$/, '');
const originName = (item) => (item.scope === 'plugin' ? pluginName(item) : item.source);
/** The folder of a plugin is a long cache path, so the index shows a path only when it helps. */
const originPath = (item) => (item.scope === 'plugin' ? item.project : item.scope === 'synced' ? '' : item.root);
const disabledFlag = (item) => item.status === 'disabled' && h('span', { class: 'flag' }, UI.disabled);

function firstSentence(text) {
  for (const { index } of text.matchAll(/[.!?](?=\s|$)/g)) {
    if (index > 20 && !/\b(?:e\.g|i\.e|etc|vs)$/.test(text.slice(0, index))) return text.slice(0, index + 1);
  }
  return text;
}

function synopsis(item) {
  const words = item.options.filter((o) => !o.syntax.startsWith('-')).map((o) => o.syntax);
  const switches = item.options.filter((o) => o.syntax.startsWith('-')).map((o) => `[${o.syntax}]`);
  return [item.invocation, words.length ? `[${words.join(' | ')}]` : '', ...switches].filter(Boolean).join(' ');
}

function inScope(item) {
  if (state.scope === 'all') return true;
  const [type, name] = state.scope.split(/:(.*)/s);
  if (type === 'project' && item.project) return !name || projectName(item.project) === name;
  return name ? item.scope === type && item.source === name : item.scope === type;
}

const isShown = (item) => !(state.hideClaude && item.fromClaude);
const visibleItems = () => state.items.filter((i) => isShown(i) && inScope(i) && matches(i));

/** The selected group can be removed or hidden. The page then shows all groups. */
function checkScope() {
  if (state.scope !== 'all' && !state.items.some((i) => isShown(i) && inScope(i))) state.scope = 'all';
}

const projectName = (folder) =>
  state.items.find((i) => i.scope === 'project' && i.root === folder)?.source ?? folder.split('/').pop();

/** The section of an item in the view by project. A plugin for one project belongs to that project. */
function ownerOf(item) {
  const folder = item.scope === 'project' ? item.root : item.project;
  if (folder) return { id: `project-${folder}`, group: 'projects', name: projectName(folder), path: folder };
  if (item.scope === 'plugin') return { id: 'plugins', group: 'shared', name: SCOPES.plugins, path: '', about: KINDS.plugin.about };
  return { id: item.scope, group: 'shared', name: ORIGINS[item.scope].one, path: originPath(item), about: ORIGINS[item.scope].about };
}

// Neighbors in this order are different, because the first projects get the colors in this order.
const PROJECT_COLORS = ['blue', 'berry', 'green', 'indigo', 'brick', 'teal', 'plum', 'moss', 'sky'];
const SHARED_COLORS = { user: 'p-rose', synced: 'p-bronze', plugins: 'p-violet', managed: 'p-gray', app: 'p-gold' };

function savedColors() {
  try {
    return JSON.parse(localStorage.getItem('colors')) ?? {};
  } catch {
    return {};
  }
}
const colors = savedColors();

/** A project keeps its color, so a new project gets a color that the other projects do not use. */
function assignColors() {
  const folders = owners(state.items).filter((o) => o.group === 'projects').map((o) => o.path);
  for (const folder of folders) {
    if (PROJECT_COLORS.includes(colors[folder])) continue;
    const uses = (color) => folders.filter((f) => colors[f] === color).length * 1000
      + Object.values(colors).filter((c) => c === color).length;
    colors[folder] = PROJECT_COLORS.reduce((best, color) => (uses(color) < uses(best) ? color : best));
  }
  localStorage.setItem('colors', JSON.stringify(colors));
}

const colorOf = (owner) => (owner.group === 'projects' ? `p-${colors[owner.path]}` : SHARED_COLORS[owner.id]);
const square = (item) => h('span', { class: `square ${colorOf(ownerOf(item))}`, 'aria-hidden': 'true' });

const SHARED_ORDER = ['user', 'synced', 'managed', 'app', 'plugins'];
function owners(items) {
  const found = new Map();
  for (const item of items) {
    const owner = ownerOf(item);
    if (!found.has(owner.id)) found.set(owner.id, { ...owner, items: [] });
    found.get(owner.id).items.push(item);
  }
  const all = [...found.values()];
  return [
    ...all.filter((o) => o.group === 'projects').sort((a, b) => a.name.localeCompare(b.name)),
    ...all.filter((o) => o.group === 'shared').sort((a, b) => SHARED_ORDER.indexOf(a.id) - SHARED_ORDER.indexOf(b.id)),
  ];
}

function matches(item) {
  const text = [item.name, item.description, item.invocation, item.source, ORIGINS[item.scope].one, item.root, item.project, item.meta.event, ...item.options.map((o) => `${o.syntax} ${o.description}`)]
    .join(' ').toLowerCase();
  return state.query.toLowerCase().split(/\s+/).every((word) => text.includes(word));
}

/** The address holds the filters, so that a reload or a bookmark keeps them. */
function saveFilters() {
  const next = new URLSearchParams();
  if (state.query) next.set('q', state.query);
  if (state.scope !== 'all') next.set('show', state.scope);
  if (state.view === 'project') next.set('view', 'project');
  if (state.hideClaude) next.set('claude', 'hide');
  history.replaceState(null, '', `${location.pathname}${next.size ? `?${next}` : ''}${location.hash}`);
}

let toastTimer;
function toast(text) {
  $('#toast').textContent = text;
  $('#toast').classList.add('shown');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.remove('shown'), 2500);
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast(`${UI.copied} ${text}`);
  } catch {
    toast(UI.copyFailed);
  }
}

const optionButton = (item, option) =>
  h('button', {
    class: 'option', translate: 'no', type: 'button', 'data-key': `${item.id}:${option.syntax}`,
    title: option.description || undefined,
    'aria-label': `${UI.copyOption} ${option.syntax}`,
    onclick: () => copy(`${item.invocation} ${option.syntax}`),
  }, option.syntax);

function originCell(item) {
  return h('div', { class: 'origin' },
    h('p', {}, square(item), h('strong', {}, ORIGINS[item.scope].one), originName(item) && ` ${originName(item)}`, disabledFlag(item)),
    state.view === 'type' && originPath(item) && h('p', { class: 'mono', translate: 'no' }, originPath(item)));
}

function row(item) {
  const isHook = item.kind === 'hook';
  const text = isHook ? item.meta.command : firstSentence(item.description);
  return h('li', { class: `row${state.view === 'project' ? ' wide' : ''}${state.changed.has(item.id) ? ' changed' : ''}${item.status === 'disabled' ? ' off' : ''}` },
    h('a', { class: 'name', translate: 'no', href: `#/item/${item.id}`, 'data-key': item.id }, isSlash(item) && item.invocation ? item.invocation : item.name),
    // In the view by project, the header of the section already gives the origin.
    state.view === 'type' || (item.scope === 'plugin' && item.project) ? originCell(item) : disabledFlag(item),
    text && h('p', { class: isHook ? 'about mono' : 'about' }, text),
    isHook && item.meta.matcher && h('p', { class: 'matcher' }, `${META.matcher}: `, h('code', { translate: 'no' }, item.meta.matcher)),
    item.options.length > 0 && h('div', { class: 'chips' }, item.options.map((o) => optionButton(item, o))),
  );
}

function hookGroups(items, level) {
  const events = Map.groupBy(items, (i) => i.meta.event ?? '');
  return [...events].map(([event, list]) => h('div', { class: 'event' },
    h(level, {}, EVENTS[event] ?? event, EVENTS[event] && h('code', {}, event)),
    h('ul', { class: 'rows' }, list.map(row)),
  ));
}

function indexView() {
  const visible = visibleItems();
  if (!state.items.length) return [h('p', { class: 'empty' }, UI.nothing)];
  if (!visible.length) {
    return [h('div', { class: 'empty' },
      h('p', {}, state.hideClaude ? UI.noResultsHidden : state.scope === 'all' ? UI.noResults : UI.noResultsScope),
      h('button', { class: 'plain', type: 'button', onclick: showAll }, UI.clear))];
  }
  const sections = state.view === 'project' ? projectSections(visible) : typeSections(visible);
  return [h('h1', { class: 'sr' }, UI.title), ...sections, !state.query && h('p', { class: 'note' }, UI.builtIn)].filter(Boolean);
}

const byKind = (items) => Object.entries(KINDS)
  .map(([kind, text]) => ({ kind, text, list: items.filter((i) => i.kind === kind) }))
  .filter(({ list }) => list.length > 0);

function rows(kind, list, hookLevel) {
  return kind === 'hook' ? hookGroups(list, hookLevel) : h('ul', { class: 'rows' }, list.map(row));
}

function typeSections(items) {
  return byKind(items).map(({ kind, text, list }) =>
    h('section', { class: `kind k-${kind}`, id: kind, 'aria-labelledby': `h-${kind}` },
      h('div', { class: 'kind-head' }, h('h2', { id: `h-${kind}` }, text.label), h('p', {}, text.about)),
      rows(kind, list, 'h3')));
}

const kindBlocks = (items, level) => byKind(items).map(({ kind, text, list }) =>
  h('div', { class: `kind-block k-${kind}` },
    h(level, { class: 'kind-name' }, text.label, h('span', { class: 'count' }, String(list.length))),
    rows(kind, list, level === 'h3' ? 'h4' : 'h5')));

function pluginBlocks(items) {
  return [...Map.groupBy(items, (i) => i.source)].map(([name, list]) => {
    const plugin = list.find((i) => i.kind === 'plugin');
    return h('div', { class: `plugin-block k-plugin${plugin && state.changed.has(plugin.id) ? ' changed' : ''}` },
      h('h3', {}, plugin ? h('a', { class: 'name', translate: 'no', href: `#/item/${plugin.id}`, 'data-key': plugin.id }, name) : name,
        plugin && h('span', { class: 'count' }, plugin.meta.version), plugin && disabledFlag(plugin)),
      plugin?.description && h('p', { class: 'about' }, plugin.description),
      kindBlocks(list.filter((i) => i !== plugin), 'h4'));
  });
}

function projectSections(items) {
  const list = owners(items);
  const sections = list.map((owner) => h('section', { class: 'owner', id: owner.id },
    h('div', { class: `owner-head ${colorOf(owner)}` },
      h('h2', {}, owner.name),
      owner.about && h('p', {}, owner.about),
      owner.path && h('p', { class: 'folder' }, h('code', { translate: 'no' }, owner.path),
        h('button', { class: 'plain', type: 'button', 'data-key': `path:${owner.id}`, 'aria-label': `${UI.copyPath}: ${owner.path}`, onclick: () => copy(owner.path) }, UI.copy))),
    owner.id === 'plugins' ? pluginBlocks(owner.items) : kindBlocks(owner.items, 'h3')));
  return [list[0]?.group === 'projects' && h('p', { class: 'lead shared-note' }, UI.sharedNote), ...sections];
}

const part = (title, ...content) => h('section', { class: 'part' }, h('h2', {}, title), content);

function originPart(item) {
  const plugin = item.scope === 'plugin' && item.kind !== 'plugin'
    ? state.items.find((i) => i.kind === 'plugin' && i.source === item.source) : undefined;
  const version = item.kind === 'plugin' ? item.meta.version : plugin?.meta.version;
  return part(UI.origin,
    h('p', {}, square(item), h('strong', {}, ORIGINS[item.scope].one), originName(item) && ` ${originName(item)}`, version && ` ${version}`,
      h('span', { class: 'hint' }, ORIGINS[item.scope].about)),
    h('div', { class: 'command' }, h('code', { translate: 'no' }, item.root),
      h('button', { type: 'button', 'data-key': 'copy-path', 'aria-label': UI.copyPath, onclick: () => copy(item.root) }, UI.copy)),
    item.project && h('p', { class: 'below' }, `${UI.forProject} `, h('code', { translate: 'no' }, item.project)),
    plugin && h('p', { class: 'below' }, h('a', { href: `#/item/${plugin.id}` }, UI.openPlugin)));
}

function detailView(item) {
  const back = h('a', { class: 'back', href: '#/' }, UI.back);
  if (!item) return [back, h('p', { class: 'empty' }, UI.removed)];
  const detail = state.detail?.id === item.id ? state.detail : null;
  const command = isSlash(item) && item.invocation;
  const meta = Object.entries(item.meta).filter(([key]) => META[key]);
  const contents = item.kind === 'plugin' ? state.items.filter((i) => i.scope === 'plugin' && i.source === item.source && i.kind !== 'plugin') : [];
  const kind = item.kind;

  const body = h('div', { class: 'prose' });
  // The server makes this HTML with raw HTML disabled, and it removes secrets first.
  if (detail?.html) body.innerHTML = detail.html;

  return [back, h('article', { class: `detail k-${kind}${state.changed.has(item.id) ? ' changed' : ''}` },
    h('p', { class: 'where' }, h('span', { class: 'tag' }, KINDS[kind].one),
      h('span', {}, h('strong', {}, ORIGINS[item.scope].one), originName(item) && ` ${originName(item)}`), disabledFlag(item)),
    h('h1', { translate: 'no' }, item.name),
    item.warnings.map((w) => h('p', { class: 'warning' }, WARNINGS[w])),
    command && part(UI.synopsis, h('div', { class: 'command' },
      h('code', {}, synopsis(item)),
      h('button', { type: 'button', 'data-key': 'copy', onclick: () => copy(item.invocation) }, UI.copy))),
    item.kind === 'skill' && !command && h('p', { class: 'lead' }, UI.automatic),
    command && part(UI.options, item.options.length
      ? h('dl', { class: 'options' }, item.options.map((o) => [
          h('dt', {}, optionButton(item, o)),
          h('dd', {}, o.description, o.stale && h('span', { class: 'stale' }, UI.stale))]))
      : h('p', {}, UI.noOptions)),
    item.description && part(UI.description, h('p', { class: 'lead' }, item.description)),
    meta.length > 0 && part(UI.details, h('dl', { class: 'meta' }, meta.map(([key, value]) => [
      h('dt', {}, META[key]),
      h('dd', { class: key === 'command' ? 'mono' : undefined }, value, key === 'event' && EVENTS[value] && h('span', { class: 'hint' }, EVENTS[value]))]))),
    contents.length > 0 && part(UI.contains, h('ul', { class: 'contents' }, contents.map((i) => h('li', { class: `k-${i.kind}` },
      h('a', { href: `#/item/${i.id}` }, i.name), h('span', {}, KINDS[i.kind].one))))),
    originPart(item),
    part(UI.files, h('p', { class: 'mono path' }, item.path)),
    detail?.html && h('details', { class: 'full', 'data-key': 'full', open: state.fullOpen === item.id, ontoggle: (e) => { if (e.target.isConnected) state.fullOpen = e.target.open ? item.id : ''; } }, h('summary', {}, UI.fullText), body),
  )];
}

function problemsView() {
  const list = [
    ...state.items.flatMap((i) => i.warnings.map((warning) => ({ warning, path: i.path, item: i }))),
    ...state.problems,
  ];
  return [h('a', { class: 'back', href: '#/' }, UI.back), h('h1', { class: 'plain-title' }, UI.problems), h('p', { class: 'lead' }, list.length ? UI.problemsAbout : UI.noProblems),
    h('ul', { class: 'problems' }, list.map((p) => h('li', {},
      p.item ? h('a', { class: 'name', href: `#/item/${p.item.id}` }, p.item.name) : null,
      h('p', {}, WARNINGS[p.warning]), h('p', { class: 'mono path' }, p.path))))];
}

const route = () => /^#\/item\/(\w+)$/.exec(location.hash)?.[1] ?? (location.hash === '#/problems' ? 'problems' : '');

function render() {
  const focused = document.activeElement?.dataset?.key;
  const id = route();
  const view = !state.items ? [h('p', { class: 'empty' }, UI.loading)]
    : id === 'problems' ? problemsView()
    : id ? detailView(state.items.find((i) => i.id === id))
    : indexView();
  $('#main').replaceChildren(...view);
  if (focused) $(`#main [data-key="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  const open = id && id !== 'problems' && state.items?.find((i) => i.id === id);
  document.title = open ? `${open.name} | ${UI.title}` : UI.title;
  renderCover(open);
}

function buildCover() {
  const modes = [['', UI.modeAuto], ['light', UI.modeLight], ['dark', UI.modeDark]];
  const saved = document.documentElement.dataset.mode ?? '';
  $('#cover').replaceChildren(
    h('a', { class: 'title', href: '#/' }, UI.title),
    h('div', { class: 'filters' },
      h('label', { class: 'field' }, h('span', {}, UI.search),
        h('input', { id: 'search', name: 'q', type: 'search', value: state.query, placeholder: UI.searchHint, autocomplete: 'off', spellcheck: 'false', oninput: onSearch })),
      h('label', { class: 'field' }, h('span', {}, UI.scope), h('select', { id: 'scope', name: 'show', onchange: onScope })),
      h('label', { class: 'check', title: UI.hideClaudeHint },
        h('input', { id: 'hide-claude', type: 'checkbox', checked: state.hideClaude, onchange: (e) => { setHideClaude(e.target.checked); toIndex(); render(); scrollTo(0, 0); } }), UI.hideClaude)),
    h('div', { class: 'switch', role: 'group', 'aria-label': UI.view },
      [['type', UI.viewType], ['project', UI.viewProject]].map(([view, text]) =>
        h('button', { type: 'button', 'data-view': view, onclick: () => setView(view) }, text))),
    h('nav', { id: 'tabs', 'aria-label': UI.title }),
    h('div', { class: 'foot' },
      h('a', { class: 'tab-problems', href: '#/problems' }, UI.problems),
      h('p', { id: 'live' }),
      h('label', { class: 'field mode' }, h('span', {}, UI.mode),
        h('select', { onchange: onMode }, modes.map(([value, text]) => h('option', { value, selected: value === saved }, text)))),
      h('button', { class: 'plain', type: 'button', onclick: () => $('#help').showModal() }, UI.help)),
  );
  $('#help').replaceChildren(
    h('h2', {}, UI.help),
    h('dl', {}, KEYS.map(([key, text]) => [h('dt', {}, h('kbd', {}, key)), h('dd', {}, text)])),
    h('form', { method: 'dialog' }, h('button', {}, UI.close)));
}

const tab = (id, label, count, current, style) => h('a', {
  class: `tab ${style}`, href: '#/', title: label, 'data-section': id, 'aria-current': current ? 'true' : undefined,
  onclick: (e) => { e.preventDefault(); goToSection(id); },
}, h('span', { class: 'tab-name' }, label), h('span', { class: 'count' }, String(count)));

const typeTabs = (items, open) => Object.entries(KINDS).map(([kind, text]) =>
  tab(kind, text.label, items.filter((i) => i.kind === kind).length, open && open.kind === kind, `k-${kind}`));

function ownerTabs(items, open) {
  const current = open && ownerOf(open).id;
  const list = owners(items);
  return [['projects', SCOPES.projects], ['shared', UI.shared]].flatMap(([name, label]) => {
    const part = list.filter((o) => o.group === name);
    return part.length ? [h('p', { class: 'tab-group' }, label), ...part.map((o) => tab(o.id, o.name, o.items.length, current === o.id, colorOf(o)))] : [];
  });
}

function setView(view) {
  state.view = view;
  localStorage.setItem('view', view);
  saveFilters();
  render();
  if (!route()) scrollTo(0, 0);
}

function renderCover(open) {
  if (!state.items) return;
  const visible = visibleItems();
  const problems = state.problems.length + state.items.reduce((n, i) => n + i.warnings.length, 0);
  // The link is in the bottom part of the cover, but on a small screen it is the last tab.
  const problemsLink = () => h('a', { class: 'tab-problems', href: '#/problems', 'aria-current': route() === 'problems' ? 'page' : undefined }, UI.problems, h('span', { class: 'count' }, String(problems)));
  $('#cover').classList.toggle('by-project', state.view === 'project');
  document.querySelectorAll('.switch button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === state.view)));
  $('#tabs').replaceChildren(
    ...(state.view === 'project' ? ownerTabs(visible, open) : typeTabs(visible, open)),
    problemsLink());
  $('.foot .tab-problems').replaceWith(problemsLink());

  const shown = state.items.filter(isShown);
  const names = (scope) => [...new Set(shown.filter((i) => i.scope === scope).map((i) => i.source))].sort();
  const folder = (name) => state.items.find((i) => i.scope === 'project' && i.source === name).root;
  const option = (value, text) => h('option', { value, selected: state.scope === value }, text);
  const used = new Set(shown.map((i) => i.scope));
  $('#scope').replaceChildren(option('all', SCOPES.all),
    ...['user', 'synced', 'managed', 'app'].filter((s) => used.has(s)).map((s) => option(s, SCOPES[s])),
    h('optgroup', { label: SCOPES.projects }, option('project', SCOPES.allProjects), names('project').map((n) => option(`project:${n}`, `${n}  (${folder(n)})`))),
    h('optgroup', { label: SCOPES.plugins }, option('plugin', SCOPES.allPlugins), names('plugin').map((n) => option(`plugin:${n}`, n))));
  renderLive();
  markSection();
}

const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
function renderLive() {
  const seconds = Math.round((Date.now() - state.changedAt) / 1000);
  const age = seconds < 60 ? relative.format(-seconds, 'second') : seconds < 3600 ? relative.format(-Math.round(seconds / 60), 'minute') : relative.format(-Math.round(seconds / 3600), 'hour');
  $('#live').className = state.live ? 'on' : 'lost';
  $('#live').replaceChildren(state.live ? UI.live : UI.offline, state.live && state.changedAt ? h('span', {}, `${UI.lastChange} ${age}`) : '');
}

/** Marks the tab of the section on the screen. A short last section never gets to the top, so a click keeps its own mark. */
function markSection() {
  if (route()) return;
  const sections = [...document.querySelectorAll('#main > section[id]')];
  if (!state.pinned || !sections.some((s) => s.id === state.section)) {
    const line = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) + 40;
    state.section = (sections.findLast((s) => s.getBoundingClientRect().top <= line) ?? sections[0])?.id ?? '';
  }
  for (const el of document.querySelectorAll('.tab')) {
    const current = el.dataset.section === state.section;
    if (current === el.hasAttribute('aria-current')) continue;
    if (!current) { el.removeAttribute('aria-current'); continue; }
    el.setAttribute('aria-current', 'location');
    const strip = $('#tabs');
    // The first tab of a group keeps the label of the group on the screen.
    const label = el.previousElementSibling;
    const start = label?.classList.contains('tab-group') ? label : el;
    if (strip.scrollWidth > strip.clientWidth) strip.scrollLeft += start.getBoundingClientRect().left - 16;
    // `scrollIntoView` also moves the page, so only the list of tabs moves here.
    const box = strip.getBoundingClientRect();
    const at = el.getBoundingClientRect();
    if (strip.scrollHeight > strip.clientHeight && (at.top < box.top || at.bottom > box.bottom - 40)) strip.scrollTop += at.top - box.top - box.height / 2;
  }
}

function goToSection(id) {
  if (route()) {
    history.pushState(null, '', `${location.pathname}${location.search}#/`);
    render();
  }
  Object.assign(state, { section: id, pinned: true });
  markSection();
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.getElementById(id)?.scrollIntoView({ behavior: still ? 'auto' : 'smooth' });
}

function toIndex() {
  if (route()) history.pushState(null, '', `${location.pathname}${location.search}#/`);
}
function onSearch(e) { state.query = e.target.value.trim(); toIndex(); saveFilters(); render(); scrollTo(0, 0); }
function onScope(e) { state.scope = e.target.value; toIndex(); saveFilters(); render(); scrollTo(0, 0); }
function onMode(e) {
  const mode = e.target.value;
  if (mode) { localStorage.setItem('mode', mode); document.documentElement.dataset.mode = mode; }
  else { localStorage.removeItem('mode'); delete document.documentElement.dataset.mode; }
}
function setHideClaude(hide) {
  state.hideClaude = hide;
  $('#hide-claude').checked = hide;
  localStorage.setItem('claude', hide ? 'hide' : 'show');
  if (state.items) checkScope();
  saveFilters();
}
function showAll() {
  setHideClaude(false);
  clearFilters();
}
function clearFilters() {
  Object.assign(state, { query: '', scope: 'all' });
  $('#search').value = '';
  saveFilters();
  render();
  $('#search').focus();
}

/** Gives nothing when the server stops during the request. The `ready` event then loads the data again. */
async function getJson(url) {
  try {
    const res = await fetch(url);
    return res.ok ? await res.json() : undefined;
  } catch {
    return undefined;
  }
}

let lastLoad = 0;
let changedTimer;
async function load(change) {
  const turn = ++lastLoad;
  // The mark must stay when a newer request replaces this one.
  if (change) for (const id of [...change.added, ...change.changed]) state.changed.add(id);
  const data = await getJson('/api/items');
  // Two requests can end in the wrong order, and the older data must not replace the newer data.
  if (!data || turn !== lastLoad) return;
  Object.assign(state, data);
  assignColors();
  checkScope();
  saveFilters();
  if (change) state.changedAt = Date.now();
  if (state.changed.size) {
    clearTimeout(changedTimer);
    changedTimer = setTimeout(() => { state.changed.clear(); document.querySelectorAll('.changed').forEach((el) => el.classList.remove('changed')); }, 2500);
  }
  render();
  await loadDetail();
}

async function loadDetail() {
  const id = route();
  if (!state.items?.some((i) => i.id === id)) return;
  const detail = await getJson(`/api/items/${id}`);
  if (!detail || route() !== id) return;
  state.detail = detail;
  render();
}

let lastIndexScroll = 0;
let wasIndex = !route();
let lastId = route();
addEventListener('scroll', () => { if (!route()) { lastIndexScroll = scrollY; markSection(); } }, { passive: true });
for (const type of ['wheel', 'touchmove', 'keydown', 'pointerdown']) addEventListener(type, () => { state.pinned = false; }, { passive: true });
addEventListener('hashchange', () => {
  const index = !route();
  const top = index && !wasIndex ? lastIndexScroll : 0;
  wasIndex = index;
  render();
  scrollTo(0, top);
  // The new view replaces the link that had the focus, so the keyboard position would go back to the start.
  const target = index ? $(`#main [data-key="${CSS.escape(lastId)}"]`) : $('#main');
  target?.focus({ preventScroll: true });
  lastId = route();
  loadDetail();
});

addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || $('#help').open) return;
  if (e.key === 'Escape') {
    if (route()) location.hash = '#/';
    else if (state.query) clearFilters();
    return;
  }
  if (e.target.matches('input, select, textarea')) return;
  if (e.key === '/') { e.preventDefault(); $('#search').focus(); }
  if (e.key === 'v') setView(state.view === 'type' ? 'project' : 'type');
  if (e.key === '?') $('#help').showModal();
  if (e.key === 'j' || e.key === 'k') {
    const links = [...document.querySelectorAll('.row .name, .plugin-block > h3 .name')];
    const at = links.indexOf(document.activeElement);
    const next = at < 0 ? links.find((l) => l.getBoundingClientRect().top > 0) : links[at + (e.key === 'j' ? 1 : -1)];
    next?.focus();
  }
});

buildCover();
// On a small screen only the tabs stay at the top, so the cover moves up by the height above them.
new ResizeObserver(() => document.documentElement.style.setProperty('--cover-lift', `${$('#tabs').offsetTop}px`)).observe($('#cover'));
saveFilters();
render();
const events = new EventSource('/api/events');
// The server sends `ready` after each connection, so a new connection also loads the missed changes.
events.addEventListener('ready', () => { state.live = true; load(); });
events.addEventListener('changed', (e) => load(JSON.parse(e.data)));
events.onerror = () => { state.live = false; renderLive(); };
setInterval(renderLive, 5000);
