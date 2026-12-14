'use strict';

const one = (selector, root = document) => root.querySelector(selector);
const all = (selector, root = document) => Array.from(root.querySelectorAll(selector));
function element(tag, text, className) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (className) el.className = className;
  return el;
}

const searchButton = element('button', 'Search', 'search-button');
searchButton.setAttribute('aria-haspopup', 'dialog');
searchButton.setAttribute('aria-keyshortcuts', 'Control+k Meta+k');
one('.bar').append(searchButton);

const panel = element('aside');
panel.id = 'details';
panel.hidden = true;
panel.setAttribute('aria-labelledby', 'detail-title');
panel.innerHTML = `
  <div class="panel-head">
    <span></span><button aria-label="Close details">×</button>
  </div>
  <div class="detail-body" aria-live="polite"></div>
  <div class="panel-nav"><button>← Previous</button><button>Next →</button></div>`;
document.body.append(panel);
const steps = new Map();
let active;
const [closePanel, previous, next] = all('button', panel);
const compact = matchMedia('(max-width: 1000px)');

// Keep the original rows as the single source for print, no-script and interactive views.
for (const figure of all('figure:has(.node)')) {
  const wrapper = figure.nextElementSibling;
  const rows = all('tr[id]', wrapper);
  const nodes = new Map(all('.node a', figure).map(link => [link.getAttribute('xlink:href')?.slice(1), link]));
  if (!rows.length || !rows.every(row => nodes.has(row.id))) continue;
  const labels = all('th', wrapper).map(th => th.textContent);
  rows.forEach((row, index) => {
    const link = nodes.get(row.id);
    link.setAttribute('aria-controls', panel.id);
    link.setAttribute('aria-expanded', 'false');
    link.setAttribute('aria-label', row.cells[0].textContent);
    steps.set(row.id, {link, row, figure, labels, rows, index});
    link.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      showStep(row.id, event.detail === 0);
    });
  });
  wrapper.classList.add('step-table');
  figure.classList.add('interactive');
}

function showStep(id, keyboard = false) {
  active?.link.setAttribute('aria-expanded', 'false');
  active = steps.get(id);
  const {link, row, labels, rows, index} = active;
  link.setAttribute('aria-expanded', 'true');
  one('.panel-head span', panel).textContent = one('nav .on').textContent + '  /  ' + (index + 1) + ' of ' + rows.length;
  const title = element('h2', row.cells[0].textContent);
  title.id = 'detail-title';
  const content = one('.detail-body', panel);
  content.replaceChildren(title);
  Array.from(row.cells).slice(1).forEach((cell, i) => {
    if (i) content.append(element('h3', labels[i + 1]));
    const p = element('p');
    p.append(...cell.cloneNode(true).childNodes);
    content.append(p);
  });
  content.scrollTop = 0;
  previous.disabled = index === 0;
  next.disabled = index === rows.length - 1;
  panel.hidden = false;
  document.body.classList.add('inspecting');
  if (location.hash !== '#' + id) history.replaceState(null, '', '#' + id);
  if (keyboard) closePanel.focus({preventScroll:true});
  // Keep the selected box visible even in horizontally scrollable diagrams.
  const rect = link.getBoundingClientRect();
  const frame = link.closest('.frame').getBoundingClientRect();
  const bottom = compact.matches ? panel.getBoundingClientRect().top : innerHeight;
  if (rect.left < frame.left || rect.right > frame.right || rect.top < 0 || rect.bottom > bottom) {
    link.scrollIntoView({block:'center', inline:'center'});
    if (compact.matches) scrollBy(0, panel.offsetHeight / 2);
  }
}

function dismiss() {
  if (!active) return;
  const {link, row} = active;
  active = null;
  link.setAttribute('aria-expanded', 'false');
  panel.hidden = true;
  document.body.classList.remove('inspecting');
  if (location.hash === '#' + row.id) history.replaceState(null, '', location.pathname + location.search);
  link.focus({preventScroll:true});
}
closePanel.onclick = dismiss;
previous.onclick = () => showStep(active.rows[active.index - 1].id);
next.onclick = () => showStep(active.rows[active.index + 1].id);
function followHash() {
  const id = location.hash.slice(1);
  if (steps.has(id)) showStep(id);
  else if (active) dismiss();
}
addEventListener('hashchange', followHash);
if (location.hash) requestAnimationFrame(followHash);

const dialog = element('dialog');
dialog.setAttribute('aria-label', 'Search the guide');
dialog.innerHTML = `
  <form><input type="search" aria-label="Search the guide" placeholder="Search the guide" autocomplete="off" autofocus>
  <button type="button" aria-label="Close search">×</button></form>
  <div class="summary" role="status"></div><div class="results"></div>`;
document.body.append(dialog);
const input = one('input', dialog);
const results = one('.results', dialog);
const summary = one('.summary', dialog);
const pages = all('nav.tabs a');
const clean = str => str.replace(/\s+/g, ' ').trim();
const normalize = str => clean(str.toLowerCase().replace(/(\d),(?=\d)/g, '$1').replace(/[_-]/g, ' '));
const records = new Map();
let loading = false;
let ready;

// Read the same HTML readers see. No separate index to regenerate after edits.
async function indexPage(page) {
  const url = page.href;
  if (records.has(url)) return;
  const response = await fetch(url);
  if (!response.ok) throw Error(response.status);
  const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
  const entries = [];
  let section = '';
  let text = [];
  const add = (id, title, body) => {
    const href = url + (id ? '#' + id : '');
    entries.push({href, page:page.textContent, title, body:clean(body),
      key:normalize([page.textContent, title, body].join(' '))});
  };
  const flush = () => { if (section && (text.length || !section.id)) add(section.id, section.textContent, text.join(' ')); };
  const nodeNames = new Map(all('.node a', doc).map(a => [
    a.getAttribute('xlink:href')?.slice(1), all('text', a).map(t => t.textContent).join(' ')
  ]));
  for (const el of all('main :is(h1,h2,p,li,figcaption,.tl .row,.chip,tbody tr)', doc)) {
    if (el.matches('h1,h2')) {
      flush();
      section = el;
      text = [];
    } else if (el.matches('tr[id]') && nodeNames.has(el.id)) {
      add(el.id, el.cells[0].textContent, Array.from(el.cells).slice(1).map(c => c.textContent).join(' ') + ' ' + nodeNames.get(el.id));
    } else if (el.id.startsWith('term-')) {
      add(el.id, el.cells[0].textContent, el.cells[1].textContent);
    } else if (!el.closest('tr[id]')) {
      text.push(el.textContent);
    }
  }
  flush();
  records.set(url, entries);
}

function renderResults() {
  const query = normalize(input.value);
  const words = query.split(' ');
  const matches = [];
  for (const page of pages) {
    const entries = records.get(page.href) || [];
    for (const entry of query ? entries : entries.slice(0, 1)) {
      if (!words.every(word => entry.key.includes(word))) continue;
      const title = normalize(entry.title);
      const score = title === query ? 4 : title.includes(query) ? 3 : entry.key.includes(query) ? 2 : 1;
      matches.push({...entry, score});
    }
  }
  matches.sort((a,b) => b.score - a.score);
  summary.textContent = loading ? 'Searching…' : records.size < pages.length ? 'Some pages could not be loaded. Reopen search to retry.' :
    !query ? 'Browse pages' : matches.length ? matches.length + (matches.length === 1 ? ' result' : ' results') : 'No results. Try another term.';
  results.replaceChildren();
  for (const match of matches) {
    const link = element('a');
    link.href = match.href;
    if (match.page !== match.title) link.append(element('small', match.page));
    link.append(element('strong', match.title));
    if (query && match.body) {
      const pos = match.body.toLowerCase().indexOf(words[0]);
      const start = Math.max(0, pos - 42);
      link.append(element('span', (start ? '…' : '') + match.body.slice(start, start + 145) + (match.body.length > start + 145 ? '…' : '')));
    }
    link.onclick = event => {
      dialog.close();
      if (link.pathname === location.pathname && steps.has(link.hash.slice(1))) {
        event.preventDefault();
        showStep(link.hash.slice(1), true);
      }
    };
    results.append(link);
  }
  results.scrollTop = 0;
}

async function openSearch() {
  dialog.showModal();
  input.select();
  if (loading) return;
  loading = true;
  renderResults();
  ready = Promise.allSettled(pages.map(indexPage));
  await ready;
  loading = false;
  renderResults();
}
searchButton.onclick = openSearch;
one('button', dialog).onclick = () => dialog.close();
dialog.onclick = e => { if (e.target === dialog) dialog.close(); };
input.oninput = renderResults;
one('form', dialog).onsubmit = async e => {
  e.preventDefault();
  const query = input.value;
  await ready;
  if (dialog.open && query === input.value) results.firstElementChild?.click();
};
document.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openSearch();
  } else if (dialog.open && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
    e.preventDefault();
    const selected = one(':focus', results);
    if (e.key === 'ArrowDown') (selected ? selected.nextElementSibling : results.firstElementChild)?.focus();
    else (selected?.previousElementSibling || input).focus();
  } else if (!dialog.open && e.key === 'Escape') dismiss();
});
