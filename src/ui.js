// Small DOM helpers for The Greater M's own components.
(function (TBM) {
  let stylesText = null;

  /** Component CSS, fetched once from the extension and shared by every shadow root. */
  function loadStyles() {
    stylesText ??= fetch(TBM.ext.runtime.getURL('styles/components.css'))
      .then(response => response.text())
      .catch(error => {
        console.warn('[The Greater M] component styles failed to load:', error);
        return '';
      });
    return stylesText;
  }

  /**
   * A host element with an open shadow root. Moodle's and the theme's selectors
   * cannot reach inside, while --nm-* / --tbm-* custom properties still inherit.
   * The host stays hidden until `ready` resolves (styles applied).
   */
  TBM.createShadowHost = function (name) {
    const host = document.createElement('div');
    host.className = 'tbm-host tbm-host--' + name;
    host.hidden = true;
    const root = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    const content = document.createElement('div');
    root.append(style, content);
    const ready = loadStyles().then(text => { style.textContent = text; });
    return { host, content, ready };
  };

  /** el('a', { class: 'x', href, onclick }, 'text', child) — children are text-safe. */
  TBM.el = function (tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value == null || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? '' : value);
    }
    node.append(...children.flat(Infinity).filter(child => child != null && child !== false));
    return node;
  };

  /** Redraw a component, keeping keyboard focus on the same control (`data-key`). */
  TBM.redraw = function (view, ...nodes) {
    const root = view.host.shadowRoot;
    const key = root.activeElement?.dataset?.key;
    view.content.replaceChildren(...nodes.flat().filter(Boolean));
    if (!key) return;
    (root.querySelector(`[data-key="${CSS.escape(key)}"]`) ?? root.querySelector('[data-key="undo"]') ?? root.querySelector('[data-key]'))?.focus({ preventScroll: true });
  };

  // ----- home pages: assignments, announcements and courses on top, the rest under 更多 -----

  function homeRoot() {
    const main = document.getElementById('region-main');
    if (!main || !TBM.isHomePage()) return null;
    let home = main.querySelector(':scope > .tbm-home');
    if (!home) {
      home = TBM.el('div', { class: 'tbm-home' });
      main.prepend(home);
    }
    return home;
  }

  /** A component on the home pages; features.css decides where each one goes. */
  TBM.homeView = function (name) {
    const home = homeRoot();
    if (!home) return null;
    const view = TBM.createShadowHost(name);
    home.append(view.host);
    return view;
  };

  // What 更多 holds on each home page, in order: the user's own lists on the dashboard, Moodle's
  // parts on the site's front page.
  const MORE = {
    'page-my-index': { hint: '課程分類、已繳交的作業', folds: ['sorting', 'done'] },
    'page-site-index': {
      hint: '學校連結、行事曆、課程總覽、過去學期',
      folds: ['shortcuts', 'calendar', 'overview', 'past', 'info', 'news', 'site-courses']
    }
  };
  const ALWAYS_CLOSED = ['calendar', 'overview']; // opening these loads a page (frontpage.js)
  let openFolds = null; // key → open, remembered across visits (storage key `foldOpen`)

  function remember(details, key) {
    openFolds ??= TBM.ext.storage.local.get({ foldOpen: {} }).then(data => data.foldOpen ?? {}, () => ({}));
    openFolds.then(state => {
      details.open = !!state[key];
      details.addEventListener('toggle', () => {
        state[key] = details.open;
        if (TBM.alive()) TBM.ext.storage.local.set({ foldOpen: state }).catch(console.warn);
      });
    });
  }

  /**
   * The collapsed section `key` inside 更多, created on first use. Returns its <details>, or
   * null if this page does not have that section.
   */
  TBM.homeFold = function (key, title, ...nodes) {
    const home = homeRoot();
    const { hint, folds } = MORE[document.body.id] ?? {};
    if (!home || !folds.includes(key)) return null;
    let more = home.parentElement.querySelector(':scope > .tbm-more');
    if (!more) {
      more = TBM.el('details', { class: 'tbm-more' },
        TBM.el('summary', {}, '更多', TBM.el('span', {}, hint)),
        TBM.el('div', { class: 'tbm-more-body' }));
      home.after(more);
      remember(more, 'more');
    }
    const body = more.lastElementChild;
    let fold = body.querySelector(`:scope > [data-fold="${key}"]`);
    if (!fold) {
      fold = TBM.el('details', { class: 'tbm-fold', 'data-fold': key }, TBM.el('summary', {}));
      const next = [...body.children].find(other => folds.indexOf(other.dataset.fold) > folds.indexOf(key));
      body.insertBefore(fold, next ?? null);
      if (!ALWAYS_CLOSED.includes(key)) remember(fold, key);
    }
    fold.firstElementChild.replaceChildren(...[title].flat().filter(Boolean));
    fold.append(...nodes);
    return fold;
  };
})(globalThis.TBM ??= {});
