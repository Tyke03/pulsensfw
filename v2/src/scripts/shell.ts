const root = document.documentElement;
const MEGA_CLOSE_MS = 250;
const megaTimers = new WeakMap<HTMLElement, number>();

function toast(message: string) {
  const region = document.getElementById('toaster');
  if (!region) return;
  region.hidden = false;
  region.textContent = message;
  window.setTimeout(() => {
    region.hidden = true;
  }, 3200);
}

function applyReader(next: { discreet?: boolean; blur?: boolean }) {
  if (typeof next.discreet === 'boolean') {
    root.classList.toggle('is-discreet', next.discreet);
    root.dataset.discreet = next.discreet ? '1' : '0';
    const real = document.querySelector('meta[name="pulse:title"]')?.getAttribute('content') || 'PulseNSFW';
    document.title = next.discreet ? 'Notes' : real;
    const icon = document.getElementById('favicon') as HTMLLinkElement | null;
    if (icon) icon.href = next.discreet ? '/favicon-discreet.svg' : '/favicon.svg';
    const word = document.querySelector('.logo-word');
    if (word) word.textContent = next.discreet ? 'Notes' : 'PULSE';
    const sub = document.querySelector('.logo-sub') as HTMLElement | null;
    if (sub) sub.hidden = next.discreet;
  }
  if (typeof next.blur === 'boolean') {
    root.classList.toggle('is-blur', next.blur);
    root.dataset.blur = next.blur ? '1' : '0';
  }
}

async function postForm(form: HTMLFormElement): Promise<boolean> {
  const response = await fetch(form.action, {
    method: 'POST',
    body: new FormData(form),
    headers: { accept: 'application/json' },
    credentials: 'same-origin',
  });
  if (!response.ok) return false;
  const data = (await response.json()) as { discreet?: boolean; blur?: boolean; nsfw?: boolean; reload?: boolean };
  applyReader(data);
  if (data.reload) window.location.reload();
  return true;
}

function openDialog(id: string) {
  const dialog = document.getElementById(id);
  if (!dialog) return;
  dialog.hidden = false;
  const input = dialog.querySelector('input, button');
  if (input instanceof HTMLElement) input.focus();
}

function closeDialog(dialog: HTMLElement) {
  dialog.hidden = true;
}

function megaItem(node: EventTarget | null): HTMLElement | null {
  if (!(node instanceof Element)) return null;
  const item = node.closest('[data-mega]');
  return item instanceof HTMLElement ? item : null;
}

function megaTrigger(item: HTMLElement): HTMLElement | null {
  const trigger = item.querySelector('[data-mega-trigger]');
  return trigger instanceof HTMLElement ? trigger : null;
}

function clearMegaTimer(item: HTMLElement) {
  const timer = megaTimers.get(item);
  if (timer) window.clearTimeout(timer);
  megaTimers.delete(item);
}

function openMega(item: HTMLElement, focusFirst = false) {
  document.querySelectorAll<HTMLElement>('[data-mega].is-open').forEach((other) => {
    if (other !== item) closeMega(other, false);
  });
  clearMegaTimer(item);
  item.classList.add('is-open');
  megaTrigger(item)?.setAttribute('aria-expanded', 'true');
  if (focusFirst) {
    const first = item.querySelector('.mega a');
    if (first instanceof HTMLElement) first.focus();
  }
}

function closeMega(item: HTMLElement, restoreFocus: boolean) {
  clearMegaTimer(item);
  item.classList.remove('is-open');
  const trigger = megaTrigger(item);
  trigger?.setAttribute('aria-expanded', 'false');
  if (restoreFocus) trigger?.focus();
}

function scheduleMegaClose(item: HTMLElement) {
  clearMegaTimer(item);
  const timer = window.setTimeout(() => closeMega(item, false), MEGA_CLOSE_MS);
  megaTimers.set(item, timer);
}

function closeOpenMegas(except?: HTMLElement | null) {
  document.querySelectorAll<HTMLElement>('[data-mega].is-open').forEach((item) => {
    if (item !== except) closeMega(item, false);
  });
}

function onClick(event: MouseEvent) {
  const target = event.target as Element | null;
  if (!target) return;

  const search = target.closest('[data-search-open]');
  if (search) {
    event.preventDefault();
    openDialog('search-dialog');
    return;
  }

  const opener = target.closest('[data-open-dialog]');
  if (opener instanceof HTMLElement && opener.dataset.openDialog) {
    openDialog(opener.dataset.openDialog);
    return;
  }

  const closer = target.closest('[data-close-dialog]');
  if (closer) {
    closer.closest('.modal')?.setAttribute('hidden', '');
    const modal = closer.closest('.modal');
    if (modal instanceof HTMLElement) closeDialog(modal);
    return;
  }

  const toastButton = target.closest('[data-toast]');
  if (toastButton instanceof HTMLElement && toastButton.dataset.toast) {
    toast(toastButton.dataset.toast);
  }

  const tab = target.closest('[role="tab"]');
  if (tab instanceof HTMLButtonElement) {
    const rootTabs = tab.closest('[data-tabs]');
    if (!rootTabs) return;
    const id = tab.dataset.tab;
    rootTabs.querySelectorAll('[role="tab"]').forEach((button) => {
      button.setAttribute('aria-selected', button === tab ? 'true' : 'false');
    });
    rootTabs.querySelectorAll('[role="tabpanel"]').forEach((panel) => {
      if (!(panel instanceof HTMLElement)) return;
      panel.hidden = panel.dataset.panel !== id;
    });
    return;
  }

  const prev = target.closest('[data-carousel-prev]');
  const next = target.closest('[data-carousel-next]');
  if (prev || next) {
    const id = (prev ?? next)?.getAttribute('data-carousel-target');
    const scroller = id ? document.getElementById(id) : null;
    scroller?.scrollBy({ left: (next ? 1 : -1) * Math.min(scroller.clientWidth * 0.8, 360), behavior: reducedMotion() ? 'auto' : 'smooth' });
  }

  document.querySelectorAll('details.menu[open]').forEach((menu) => {
    if (!menu.contains(target)) menu.removeAttribute('open');
  });
}

function reducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

document.addEventListener('pointerover', (event) => {
  if (event.pointerType && event.pointerType !== 'mouse') return;
  const item = megaItem(event.target);
  if (!item) return;
  openMega(item);
});

document.addEventListener('pointerout', (event) => {
  if (event.pointerType && event.pointerType !== 'mouse') return;
  const item = megaItem(event.target);
  if (!item) return;
  const next = event.relatedTarget;
  if (next instanceof Node && item.contains(next)) return;
  scheduleMegaClose(item);
});

document.addEventListener('focusout', (event) => {
  const item = megaItem(event.target);
  if (!item || !item.classList.contains('is-open')) return;
  const next = event.relatedTarget;
  if (next instanceof Node && item.contains(next)) return;
  scheduleMegaClose(item);
});

document.addEventListener('focusin', (event) => {
  const item = megaItem(event.target);
  if (!item) return;
  clearMegaTimer(item);
});

document.addEventListener('click', (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const trigger = target.closest('[data-mega-trigger]');
  if (trigger instanceof HTMLElement) {
    const item = trigger.closest('[data-mega]');
    if (!(item instanceof HTMLElement)) return;
    if (!item.classList.contains('is-open')) {
      event.preventDefault();
      event.stopPropagation();
      openMega(item);
    }
    return;
  }
  if (!target.closest('[data-mega]')) closeOpenMegas();
}, true);

document.addEventListener('click', (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  if (!target.closest('[data-search-open]')) return;
  event.preventDefault();
  event.stopPropagation();
  openDialog('search-dialog');
}, true);

document.addEventListener('click', onClick);

document.addEventListener('submit', (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  if (form.id === 'nsfw-toggle') {
    event.preventDefault();
    void postForm(form).then((ok) => {
      if (!ok) toast('NSFW mode stays off until age verification passes.');
    });
    return;
  }
  if (form.hasAttribute('data-pref-form')) {
    event.preventDefault();
    const data = new FormData(form);
    void postForm(form).then((ok) => {
      if (!ok) {
        HTMLFormElement.prototype.submit.call(form);
        return;
      }
      toast('Saved on this browser.');
      const discreet = data.get('discreet');
      const blur = data.get('blur');
      if (discreet === '0' || discreet === '1') {
        const button = form.querySelector('button');
        if (button) button.textContent = `Discreet mode ${discreet === '1' ? 'on' : 'off'}`;
      }
      if (blur === '0' || blur === '1') {
        const button = form.querySelector('button');
        if (button) button.textContent = `Blur ${blur === '1' ? 'on' : 'off'}`;
      }
    });
  }
});

document.addEventListener('keydown', (event) => {
  const target = event.target;
  if (event.key === 'Escape') {
    const openMegaItem = document.querySelector('[data-mega].is-open');
    if (openMegaItem instanceof HTMLElement) {
      event.preventDefault();
      closeMega(openMegaItem, true);
    }
    document.querySelectorAll('.modal:not([hidden])').forEach((node) => {
      if (node instanceof HTMLElement && node.id !== '') closeDialog(node);
    });
    closeAllLivePanels();
  }
  if ((event.key === 'Enter' || event.key === ' ') && target instanceof HTMLElement) {
    const trigger = target.closest('[data-mega-trigger]');
    if (trigger instanceof HTMLElement && document.activeElement === trigger) {
      const item = trigger.closest('[data-mega]');
      if (item instanceof HTMLElement && !item.classList.contains('is-open')) {
        event.preventDefault();
        openMega(item, true);
      } else if (event.key === ' ' && item instanceof HTMLElement) {
        event.preventDefault();
        trigger.click();
      }
    }
  }
  if (event.key === 'H' && event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey) {
    const typing = event.target instanceof HTMLElement && event.target.closest('input, textarea');
    if (typing) return;
    event.preventDefault();
    const hidden = root.classList.contains('is-discreet') || root.classList.contains('is-blur');
    const body = new URLSearchParams();
    body.set('discreet', hidden ? '0' : '1');
    body.set('blur', hidden ? '0' : '1');
    body.set('return', location.pathname);
    applyReader({ discreet: !hidden, blur: !hidden });
    void fetch('/api/reader/prefs', {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
      body,
      credentials: 'same-origin',
    });
  }
});

function bindCarousels() {
  document.querySelectorAll<HTMLElement>('[data-carousel]').forEach((scroller) => {
    const id = scroller.id;
    const prev = document.querySelector(`[data-carousel-prev][data-carousel-target="${id}"]`);
    const next = document.querySelector(`[data-carousel-next][data-carousel-target="${id}"]`);
    const update = () => {
      const max = scroller.scrollWidth - scroller.clientWidth - 4;
      if (prev instanceof HTMLButtonElement) prev.disabled = scroller.scrollLeft <= 4;
      if (next instanceof HTMLButtonElement) next.disabled = scroller.scrollLeft >= max;
    };
    update();
    scroller.addEventListener('scroll', update, { passive: true });
  });
}

document.addEventListener('astro:page-load', () => {
  root.classList.add('js');
  bindCarousels();
  closeAllLivePanels();
});

root.classList.add('js');
bindCarousels();

/* ---- Live search (progressive enhancement only; forms still GET with JS off) ---- */
const SEARCH_LIVE_MS = 260;
const liveTimers = new WeakMap<HTMLInputElement, number>();
const livePanels = new WeakMap<HTMLInputElement, HTMLElement>();
const liveControllers = new WeakMap<HTMLInputElement, AbortController>();

function closeAllLivePanels() {
  document.querySelectorAll<HTMLDivElement>('.search-live:not([hidden])').forEach((panel) => {
    panel.hidden = true;
  });
}

function livePanelFor(input: HTMLInputElement): HTMLElement {
  const existing = livePanels.get(input);
  if (existing && existing.isConnected) return existing;
  const panel = document.createElement('div');
  panel.className = 'search-live';
  panel.hidden = true;
  input.form?.appendChild(panel);
  livePanels.set(input, panel);
  return panel;
}

type LiveHit = { title: string; href: string; kicker: string; topic: string };
type ClickContext = { searchId: string | null; hits: LiveHit[] };

const panelClicks = new WeakMap<HTMLElement, ClickContext>();

function clickedSlug(href: string): string {
  const clean = href.split(/[?#]/)[0].replace(/\/+$/, '');
  const slug = clean.slice(clean.lastIndexOf('/') + 1);
  try {
    return decodeURIComponent(slug);
  } catch {
    return slug;
  }
}

/** DEC-20261206-01: attach a click to its search row. Advisory analytics only. */
function reportClick(searchId: string | null, slug: string, rank: number) {
  if (!searchId || !slug || !Number.isInteger(rank) || rank < 1) return;
  const body = JSON.stringify({ search_id: searchId, slug, rank });
  try {
    if (navigator.sendBeacon) {
      navigator.sendBeacon('/api/search/click', new Blob([body], { type: 'text/plain;charset=UTF-8' }));
      return;
    }
    void fetch('/api/search/click', {
      method: 'POST',
      body,
      headers: { 'content-type': 'text/plain;charset=UTF-8' },
      keepalive: true,
    });
  } catch {
    // never let telemetry break navigation
  }
}

function lifSearchRow(hit: LiveHit, rank: number): HTMLElement {
  const link = document.createElement('a');
  link.className = 'search-live-row';
  link.href = hit.href;
  link.dataset.rank = String(rank);
  const kicker = document.createElement('span');
  kicker.className = 'search-live-kind';
  kicker.textContent = hit.kicker;
  const title = document.createElement('span');
  title.className = 'search-live-title';
  title.textContent = hit.title;
  link.append(kicker, title);
  return link;
}

async function runLiveSearch(input: HTMLInputElement) {
  const q = input.value.trim();
  const panel = livePanelFor(input);
  if (!q) {
    panel.hidden = true;
    panel.replaceChildren();
    return;
  }
  const controller = liveControllers.get(input);
  if (controller) controller.abort();
  const next = new AbortController();
  liveControllers.set(input, next);
  try {
    const response = await fetch(`/api/search?q=${encodeURIComponent(q)}&type=all&suggest=1`, {
      signal: next.signal,
      credentials: 'same-origin',
    });
    if (!response.ok) {
      panel.hidden = true;
      return;
    }
    const data = (await response.json()) as {
      q: string;
      count: number;
      hits: LiveHit[];
      suggestion?: { query: string; count: number } | null;
      search_id?: string | null;
    };
    panel.replaceChildren();
    panelClicks.set(panel, { searchId: data.search_id ?? null, hits: data.hits });
    data.hits.slice(0, 7).forEach((hit, index) => panel.appendChild(lifSearchRow(hit, index + 1)));
    if (data.suggestion) {
      const guess = document.createElement('a');
      guess.className = 'search-live-row search-live-suggestion';
      guess.href = `/search?q=${encodeURIComponent(data.suggestion.query)}`;
      guess.textContent = `Did you mean "${data.suggestion.query}"?`;
      panel.appendChild(guess);
    }
    const footer = document.createElement('a');
    footer.className = 'search-live-all';
    footer.href = `/search?q=${encodeURIComponent(data.q)}`;
    footer.textContent = data.count > 0
      ? `All results for “${data.q}”`
      : `Nothing matches “${data.q}” yet — see the full search`;
    panel.appendChild(footer);
    panel.hidden = false;
  } catch (error) {
    if ((error as Error).name !== 'AbortError') panel.hidden = true;
  }
}

document.addEventListener('input', (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement) || target.type !== 'search') return;
  const form = target.form;
  if (!form || !form.hasAttribute('data-search-live')) return;
  window.clearTimeout(liveTimers.get(target));
  const timer = window.setTimeout(() => {
    void runLiveSearch(target);
  }, SEARCH_LIVE_MS);
  liveTimers.set(target, timer);
});

document.addEventListener('focusout', (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  const form = target.form;
  if (!form || !form.hasAttribute('data-search-live')) return;
  const next = event.relatedTarget;
  if (next instanceof Node && form.contains(next)) return;
  window.setTimeout(() => {
    const panel = livePanels.get(target);
    if (panel && !panel.contains(document.activeElement)) panel.hidden = true;
  }, 120);
});

document.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  if (event.target.closest('.search-live')) return;
  document.querySelectorAll<HTMLDivElement>('.search-live:not([hidden])').forEach((node) => {
    node.hidden = true;
  });
}, true);

// DEC-20261206-01: click capture for the suggestion panel and the /search results.
document.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  const link = event.target.closest('a[href]');
  if (!(link instanceof HTMLAnchorElement)) return;
  const slug = clickedSlug(link.getAttribute('href') ?? '');
  if (!slug) return;
  const panel = link.closest('.search-live');
  if (panel instanceof HTMLElement) {
    const context = panelClicks.get(panel);
    const rank = Number(link.dataset.rank ?? 0);
    if (context) reportClick(context.searchId, slug, rank);
    return;
  }
  const results = link.closest('.results[data-search-id]');
  if (results instanceof HTMLElement) {
    const card = link.closest('[data-search-rank]');
    const rank = card instanceof HTMLElement ? Number(card.dataset.searchRank ?? 0) : 0;
    reportClick(results.dataset.searchId || null, slug, rank);
  }
});
