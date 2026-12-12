import { initBackNav, pushBackLayer, recordBackView } from '@/features/shell/back-nav';

const tick = () => new Promise((r) => setTimeout(r, 20));
const popped = () => new Promise((r) => window.addEventListener('popstate', () => setTimeout(r, 0), { once: true }));

describe('back navigation in the page (history, windows, popstate)', () => {
  const restored: unknown[] = [];
  let modal: HTMLElement;

  beforeAll(() => {
    document.body.innerHTML = '<div id="edit-modal" style="display:none"></div>';
    modal = document.getElementById('edit-modal') as HTMLElement;
    (window as unknown as Record<string, unknown>).closeEdit = () => {
      modal.style.display = 'none';
    };
    initBackNav((snap) => {
      restored.push(snap);
    });
  });

  it('a screen, a window over it, then back closes the window and back again returns to the first screen', async () => {
    recordBackView({ kind: 'tab', tab: 'home' });
    recordBackView({ kind: 'tab', tab: 'attendance' });
    const start = history.length;
    modal.style.display = 'block';
    await tick();
    expect(history.length).toBe(start + 1);

    const first = popped();
    history.back();
    await first;
    expect(modal.style.display).toBe('none');
    expect(restored).toEqual([]);

    const second = popped();
    history.back();
    await second;
    expect(restored).toEqual([{ kind: 'tab', tab: 'home' }]);
  });

  it('a window closed by the app gives its history entry back', async () => {
    recordBackView({ kind: 'tab', tab: 'stats' });
    const before = history.length;
    modal.style.display = 'block';
    await tick();
    expect(history.length).toBe(before + 1);
    const back = popped();
    modal.style.display = 'none'; // the window's own ✕
    await back;
    expect(restored).toHaveLength(1); // nothing was restored: it only undid its own entry
  });

  it('a layer (a sheet) is closed by back through its own close function', async () => {
    let closed = false;
    const release = pushBackLayer(() => {
      closed = true;
    });
    await tick();
    const back = popped();
    history.back();
    await back;
    expect(closed).toBe(true);
    release();
  });
});
