import { createBackNav, type BackNav, type ViewSnap } from '@/core/back-nav';

// DOM side of the phone's back button (the logic is in src/core/back-nav.ts): watches the windows that open over the app,
// listens to popstate, and puts a screen back through the function the app gives it.

// every window that opens over the app (by its own inline display) and the global function that closes it
const OVERLAY_CLOSERS: Record<string, string> = {
  'add-deacon-modal': 'closeAddDeaconModal',
  'delete-deacon-modal': 'closeDeleteDeaconModal',
  'deacon-profile-modal': 'closeDeaconProfile',
  'import-attendance-modal': 'closeImportModal',
  'import-students-modal': 'closeImportStudentsModal',
  'creds-import-modal': 'closeCredsImportModal',
  'plinks-modal': 'closePhotoLinksModal',
  'plink-view-modal': 'closeStudentPhotoLink',
  'dash-view': 'closeDashboard',
  'profile-modal': 'closeProfile',
  'star-modal': 'closeStarModal',
  'edit-modal': 'closeEdit',
  'bad-flag-modal': 'closeBadFlag',
  'bad-fix-modal': 'closeBadFix',
  'export-modal': 'closeExportModal'
};
// the full-screen React screens (settings, roles, join requests...) open in this one element, created and removed by openReactScreen
const REACT_OVERLAY = 'react-overlay';
const OVERLAY_IDS = [...Object.keys(OVERLAY_CLOSERS), REACT_OVERLAY];

const globals = window as unknown as Record<string, unknown>;
let nav: BackNav | null = null;
// small "pages" inside a React screen (a sheet, a kid's file): each registers a function that closes it
const layers = new Map<string, () => void>();
let layerSeq = 0;

function isOverlayOpen(id: string): boolean {
  if (id.startsWith('layer-')) {
    return layers.has(id);
  }
  const el = document.getElementById(id);
  if (!el) {
    return false;
  }
  if (id === REACT_OVERLAY) {
    return true;
  }
  return el.style.display !== '' && el.style.display !== 'none';
}

function callGlobal(name: string | undefined): boolean {
  const fn = name ? globals[name] : undefined;
  if (typeof fn !== 'function') {
    return false;
  }
  (fn as () => void)();
  return true;
}

function closeOverlay(id: string): void {
  if (id.startsWith('layer-')) {
    const close = layers.get(id);
    layers.delete(id);
    close?.();
    return;
  }
  if (id === REACT_OVERLAY) {
    callGlobal('closeReactOverlay');
    return;
  }
  callGlobal(OVERLAY_CLOSERS[id]);
  const el = document.getElementById(id);
  if (el && isOverlayOpen(id)) {
    el.style.display = 'none';
  }
}

function syncOverlays(onlyOpened: boolean): void {
  if (!nav) {
    return;
  }
  OVERLAY_IDS.forEach((id) => {
    if (isOverlayOpen(id)) {
      nav?.overlayOpened(id);
    } else if (!onlyOpened) {
      nav?.overlayClosed(id);
    }
  });
}

/** Call once, with the function that shows the screen a snapshot describes. */
export function initBackNav(restoreView: (snap: ViewSnap) => void): void {
  if (nav) {
    return;
  }
  nav = createBackNav({ history, restoreView, isOverlayOpen, closeOverlay });
  window.addEventListener('popstate', (e) => {
    nav?.onPopState(e.state);
  });
  const watcher = new MutationObserver(() => syncOverlays(false));
  OVERLAY_IDS.forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
      watcher.observe(el, { attributes: true, attributeFilter: ['style'] });
    }
  });
  watcher.observe(document.body, { childList: true }); // the React overlay is added to / removed from the body
}

/** The person moved to another screen: back will return to the one before it. */
export function recordBackView(snap: ViewSnap): void {
  if (!nav) {
    return;
  }
  syncOverlays(true); // a window opened a moment ago keeps its place below the new screen
  nav.recordView(snap);
}

/** An in-page "back" button: goes back through the history when there is a screen before this one, otherwise does `fallback`. */
export function backOrElse(fallback: () => void): void {
  if (nav && nav.canGoBack()) {
    history.back();
  } else {
    fallback();
  }
}

/** Runs `fn` without recording the screens it opens (the app putting a screen back itself). */
export function withoutBackEntry(fn: () => void): void {
  if (nav) {
    nav.quiet(fn);
  } else {
    fn();
  }
}

/**
 * A React sheet / sub-page just opened: back closes it (by calling `close`) before leaving the screen. Returns the function to call
 * when the app closes it by itself. Registered on the next tick so a quick open-and-close (React strict mode) leaves no entry.
 */
export function pushBackLayer(close: () => void): () => void {
  layerSeq += 1;
  const id = `layer-${layerSeq}`;
  layers.set(id, close);
  const timer = window.setTimeout(() => {
    if (layers.has(id)) {
      nav?.overlayOpened(id);
    }
  }, 0);
  return () => {
    window.clearTimeout(timer);
    if (layers.delete(id)) {
      nav?.overlayClosed(id);
    }
  };
}

(window as unknown as { pushBackLayer?: typeof pushBackLayer }).pushBackLayer = pushBackLayer;
