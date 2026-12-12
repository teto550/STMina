import { describe, expect, it } from 'vitest';
import { createBackNav, type ViewSnap } from '@/core/back-nav';

// a tiny browser history: back() fires popstate later (like a real browser), flush() delivers it
class FakeBrowser {
  entries: unknown[] = [{ page: 'start' }];
  pos = 0;
  pending: unknown[] = [];
  onPop: (state: unknown) => void = () => undefined;
  pushState = (state: unknown) => {
    this.entries.length = this.pos + 1;
    this.entries.push(state);
    this.pos += 1;
  };
  replaceState = (state: unknown) => {
    this.entries[this.pos] = state;
  };
  back = () => {
    if (this.pos === 0) {
      return;
    }
    this.pos -= 1;
    this.pending.push(this.entries[this.pos]);
  };
  // the phone's back button
  pressBack() {
    this.back();
    this.flush();
  }
  flush() {
    while (this.pending.length) {
      this.onPop(this.pending.shift());
    }
  }
}

function setup() {
  const browser = new FakeBrowser();
  const open = new Set<string>();
  const shown: ViewSnap[] = [];
  const nav = createBackNav({
    history: browser,
    restoreView: (snap) => {
      shown.push(snap);
    },
    isOverlayOpen: (id) => open.has(id),
    closeOverlay: (id) => {
      open.delete(id);
    }
  });
  browser.onPop = (s) => nav.onPopState(s);
  return { browser, nav, open, shown };
}

const home: ViewSnap = { kind: 'tab', tab: 'home' };
const att: ViewSnap = { kind: 'tab', tab: 'attendance' };
const stats: ViewSnap = { kind: 'tab', tab: 'stats' };

describe('back navigation', () => {
  it('the first screen takes the page entry, no extra entry', () => {
    const { browser, nav } = setup();
    nav.recordView(home);
    expect(browser.entries).toHaveLength(1);
    expect(browser.pos).toBe(0);
  });

  it('back returns to the screen before, one step at a time', () => {
    const { browser, nav, shown } = setup();
    nav.recordView(home);
    nav.recordView(att);
    nav.recordView(stats);
    browser.pressBack();
    expect(shown).toEqual([att]);
    browser.pressBack();
    expect(shown).toEqual([att, home]);
  });

  it('does not add an entry when the same screen is opened again', () => {
    const { browser, nav } = setup();
    nav.recordView(home);
    nav.recordView(att);
    nav.recordView(att);
    expect(browser.entries).toHaveLength(2);
  });

  it('screens opened by the back button itself are not recorded again', () => {
    const { browser, nav } = setup();
    let n: ReturnType<typeof createBackNav>;
    const b = new FakeBrowser();
    n = createBackNav({
      history: b,
      restoreView: (snap) => {
        n.recordView(snap);
      },
      isOverlayOpen: () => false,
      closeOverlay: () => undefined
    });
    b.onPop = (s) => n.onPopState(s);
    n.recordView(home);
    n.recordView(att);
    b.pressBack();
    expect(b.entries).toHaveLength(2);
    expect(b.pos).toBe(0);
    expect(browser.pos).toBe(0);
    expect(nav).toBeTruthy();
  });

  it('back from the first screen is left to the browser (it leaves the app)', () => {
    const { browser, nav, shown } = setup();
    nav.recordView(home);
    browser.pressBack();
    expect(shown).toEqual([]);
    expect(browser.pos).toBe(0);
  });

  it('back closes an open window first, and keeps the screen', () => {
    const { browser, nav, open, shown } = setup();
    nav.recordView(home);
    nav.recordView(att);
    open.add('edit-modal');
    nav.overlayOpened('edit-modal');
    browser.pressBack();
    expect(open.has('edit-modal')).toBe(false);
    expect(shown).toEqual([]);
    browser.pressBack();
    expect(shown).toEqual([home]);
  });

  it('a window closed by the app (its own button) gives its entry back', () => {
    const { browser, nav, open, shown } = setup();
    nav.recordView(home);
    nav.recordView(att);
    open.add('profile-modal');
    nav.overlayOpened('profile-modal');
    open.delete('profile-modal');
    nav.overlayClosed('profile-modal');
    browser.flush();
    expect(browser.pos).toBe(1);
    browser.pressBack();
    expect(shown).toEqual([home]);
  });

  it('two windows on top of each other close one by one', () => {
    const { browser, nav, open } = setup();
    nav.recordView(home);
    open.add('profile-modal');
    nav.overlayOpened('profile-modal');
    open.add('edit-modal');
    nav.overlayOpened('edit-modal');
    browser.pressBack();
    expect(open.has('edit-modal')).toBe(false);
    expect(open.has('profile-modal')).toBe(true);
    browser.pressBack();
    expect(open.has('profile-modal')).toBe(false);
  });

  it('a window closed and then a new screen opened at once: the screen takes its place', () => {
    const { browser, nav, open, shown } = setup();
    nav.recordView(home);
    nav.recordView(att);
    open.add('edit-modal');
    nav.overlayOpened('edit-modal');
    open.delete('edit-modal');
    nav.recordView(stats);
    nav.overlayClosed('edit-modal');
    browser.flush();
    expect(browser.entries).toHaveLength(3);
    expect(browser.pos).toBe(2);
    browser.pressBack();
    expect(shown).toEqual([att]);
  });

  it('skips an entry whose window was closed in the middle of the stack', () => {
    const { browser, nav, open, shown } = setup();
    nav.recordView(home);
    open.add('edit-modal');
    nav.overlayOpened('edit-modal');
    nav.recordView(att); // opened another screen with the window still open
    open.delete('edit-modal');
    nav.overlayClosed('edit-modal');
    browser.pressBack(); // from att: lands on the dead window entry, goes on to home
    expect(shown).toEqual([home]);
    expect(browser.pos).toBe(0);
  });

  it('ignores history entries that are not the app\'s', () => {
    const { nav, shown } = setup();
    nav.recordView(home);
    nav.onPopState(null);
    nav.onPopState({ other: 1 });
    expect(shown).toEqual([]);
  });

  it('skips the entries left by an earlier load of the page (after a refresh)', () => {
    const browser = new FakeBrowser();
    const shown: ViewSnap[] = [];
    const make = (sid: string) => {
      const n = createBackNav({ history: browser, sid, restoreView: (snap) => { shown.push(snap); }, isOverlayOpen: () => false, closeOverlay: () => undefined });
      browser.onPop = (st) => n.onPopState(st);
      return n;
    };
    const before = make('old');
    before.recordView(home);
    before.recordView(att);
    // refresh: a new load of the page, the browser history stays
    const after = make('new');
    after.recordView(home);
    expect(browser.pos).toBe(1);
    browser.pressBack(); // lands on the old load's entries: nothing is shown, it keeps going back and leaves
    expect(shown).toEqual([]);
    expect(browser.pos).toBe(0);
  });

  it('knows whether there is a screen to go back to', () => {
    const { nav, open } = setup();
    nav.recordView(home);
    expect(nav.canGoBack()).toBe(false);
    nav.recordView(att);
    expect(nav.canGoBack()).toBe(true);
    open.add('edit-modal');
    nav.overlayOpened('edit-modal');
    expect(nav.canGoBack()).toBe(false);
  });
});
