// The phone's back button used to leave the app, because the app never added anything to the browser history. This keeps a
// stack of "entries" in step with the browser history: every screen the person moves to (a tab, the class list, the servants
// section...) and every window that opens over it (a modal, a React overlay) is one entry. Back then undoes ONE entry:
// it closes the window that is open, or returns to the screen before. On the very first screen there is nothing before it,
// so back leaves the app as it always did.
//
// This file is pure logic (no DOM, no Firebase) so it can be tested with a fake history; the DOM side is in
// `src/features/shell/back-nav.ts`.

export type ViewSnap = Record<string, string | number | null>;

type ViewEntry = { type: 'view'; snap: ViewSnap };
type OverlayEntry = { type: 'overlay'; id: string; dead: boolean };
type Entry = ViewEntry | OverlayEntry;

export type HistoryLike = {
  pushState(state: unknown, title: string): void;
  replaceState(state: unknown, title: string): void;
  back(): void;
};

export type BackNavDeps = {
  history: HistoryLike;
  // shows the screen described by `snap` (must NOT record a new entry itself, the caller guards that)
  restoreView: (snap: ViewSnap) => void;
  isOverlayOpen: (id: string) => boolean;
  closeOverlay: (id: string) => void;
  /** names this page load; history entries left by an earlier load of the page (a refresh) carry another one and are skipped */
  sid?: string;
};

export const BACK_NAV_KEY = 'stminaNav';

export const BACK_NAV_SID_KEY = 'stminaSid';

const sameView = (a: ViewSnap, b: ViewSnap): boolean => JSON.stringify(a) === JSON.stringify(b);

export function createBackNav(deps: BackNavDeps) {
  const entries: Entry[] = [];
  let index = -1;
  let restoring = false;
  let ignorePops = 0;
  let needRestore = false;

  const sid = deps.sid ?? Math.random().toString(36).slice(2);
  const stateFor = (i: number) => ({ [BACK_NAV_KEY]: i, [BACK_NAV_SID_KEY]: sid });

  function nearestViewAt(i: number): ViewSnap | undefined {
    for (let j = Math.min(i, entries.length - 1); j >= 0; j--) {
      const e = entries[j];
      if (e && e.type === 'view') {
        return e.snap;
      }
    }
    return undefined;
  }

  // runs `fn` without recording anything it navigates to (used when the app itself puts a screen back)
  function quiet(fn: () => void): void {
    const was = restoring;
    restoring = true;
    try {
      fn();
    } finally {
      restoring = was;
    }
  }

  function restore(snap: ViewSnap | undefined): void {
    if (!snap) {
      return;
    }
    quiet(() => deps.restoreView(snap));
  }

  // the person moved to another screen: one more entry (the first screen only replaces the page's own entry)
  function recordView(snap: ViewSnap): void {
    if (restoring) {
      return;
    }
    const current = nearestViewAt(index);
    if (current && sameView(current, snap)) {
      return;
    }
    const top = entries[index];
    if (index === -1) {
      entries.push({ type: 'view', snap });
      index = 0;
      deps.history.replaceState(stateFor(index), '');
      return;
    }
    // a window that was just closed and is still the top entry: the new screen takes its place (no async history.back())
    if (top && top.type === 'overlay' && !deps.isOverlayOpen(top.id)) {
      entries[index] = { type: 'view', snap };
      deps.history.replaceState(stateFor(index), '');
      return;
    }
    entries.length = index + 1;
    entries.push({ type: 'view', snap });
    index += 1;
    deps.history.pushState(stateFor(index), '');
  }

  function liveOverlayIndex(id: string): number {
    for (let i = index; i >= 0; i--) {
      const e = entries[i];
      if (e && e.type === 'overlay' && e.id === id && !e.dead) {
        return i;
      }
    }
    return -1;
  }

  // a window opened over the screen: one more entry, so back closes it first
  function overlayOpened(id: string): void {
    if (index === -1 || liveOverlayIndex(id) !== -1) {
      return;
    }
    entries.length = index + 1;
    entries.push({ type: 'overlay', id, dead: false });
    index += 1;
    deps.history.pushState(stateFor(index), '');
  }

  // a window was closed by the app itself (its own ✕ / save button), not by the back button
  function overlayClosed(id: string): void {
    const i = liveOverlayIndex(id);
    if (i === -1) {
      return;
    }
    if (i === index) {
      entries.length = index;
      index -= 1;
      ignorePops += 1;
      deps.history.back();
      return;
    }
    (entries[i] as OverlayEntry).dead = true;
  }

  // the browser went to another history entry (the phone's back button, or the swipe)
  function onPopState(state: unknown): void {
    if (ignorePops > 0) {
      ignorePops -= 1;
      return;
    }
    const bag = state && typeof state === 'object' ? (state as Record<string, unknown>) : {};
    const raw = bag[BACK_NAV_KEY];
    if (typeof raw !== 'number') {
      return; // an entry that is not ours (before the app opened): the browser is leaving the app anyway
    }
    if (bag[BACK_NAV_SID_KEY] !== sid) {
      deps.history.back(); // left by an earlier load of the page (a refresh): nothing to show there, keep going back
      return;
    }
    if (raw === index) {
      return;
    }
    if (raw > index) {
      // forward (rare): just stay in step with the browser
      index = Math.min(raw, entries.length - 1);
      restore(nearestViewAt(index));
      return;
    }
    const from = index;
    index = raw;
    for (let i = from; i > raw; i--) {
      const e = entries[i];
      if (!e) {
        continue;
      }
      if (e.type === 'overlay') {
        if (!e.dead && deps.isOverlayOpen(e.id)) {
          deps.closeOverlay(e.id);
        }
      } else {
        needRestore = true;
      }
    }
    const landed = entries[raw];
    if (landed && landed.type === 'overlay') {
      if (landed.dead || !deps.isOverlayOpen(landed.id)) {
        // that window is already closed: keep going back to the entry before it
        landed.dead = true;
        deps.history.back();
        return;
      }
    }
    if (needRestore) {
      needRestore = false;
      restore(nearestViewAt(raw));
    }
  }

  return {
    recordView,
    quiet,
    // is there a screen before this one (and no window open over it)?
    canGoBack: () => index > 0 && entries[index]?.type === 'view',
    overlayOpened,
    overlayClosed,
    onPopState,
    // for tests
    debug: () => ({ index, entries: entries.map((e) => ({ ...e })), ignorePops })
  };
}

export type BackNav = ReturnType<typeof createBackNav>;
