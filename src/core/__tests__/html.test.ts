import { readFileSync } from 'node:fs';
import { esc, jsArg } from '@/core/html';

describe('esc / jsArg', () => {
  it('text cannot open a tag or leave an attribute', () => {
    const host = document.createElement('div');
    const evil = `<img src=x onerror=alert(1)>"'&`;
    host.innerHTML = `<b title="${esc(evil)}">${esc(evil)}</b>`;
    expect(host.querySelector('img')).toBeNull();
    expect(host.textContent).toBe(evil);
    expect(host.querySelector('b')?.title).toBe(evil);
    expect([esc(null), esc(undefined), esc(0)]).toEqual(['', '', '0']);
  });

  it('an argument of an inline handler stays one string, whatever it holds', () => {
    for (const evil of [`');window.hacked=1;//`, `\\');window.hacked=1;//`, `"><script>`, `مينا "أبو" يوسف's`]) {
      const host = document.createElement('div');
      host.innerHTML = `<button onclick="got('${jsArg(evil)}')"></button>`;
      const code = host.querySelector('button')!.getAttribute('onclick')!;
      let got: unknown;
      new Function('got', code)((v: unknown) => { got = v; });
      expect(got).toBe(evil);
      expect((window as unknown as { hacked?: number }).hacked).toBeUndefined();
    }
  });
});

describe('the old screens escape what people wrote', () => {
  it.each(['attendance/attendance', 'students/stars', 'students/students', 'students/student-profile', 'dashboard/stats', 'dashboard/dashboard', 'servants/online', 'servants/deacons-tab', 'servants/servants', 'servants/deacon-attendance', 'import-export/id-cards'])('%s', (file) => {
    const html = readFileSync(`src/features/${file}.ts`, 'utf8').split('\n').filter((l) => /<[a-z]/.test(l)).join('\n');
    expect(html).not.toMatch(/\$\{(s|a|r|f)\.(name|val|action|details|id|grade)\}/);
    expect(html).not.toMatch(/>\$\{(name|d|label)\}</);
  });
});
