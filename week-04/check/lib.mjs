// 확인 도구 공용 부품: 크롬을 화면 없이 켜고, 명령을 보내고, 사진을 찍는다.
// 새 패키지 없이 Node.js 와 컴퓨터에 깔린 크롬(없으면 엣지)만 쓴다.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const HERE  = dirname(fileURLToPath(import.meta.url));
export const SHOTS = join(HERE, 'shots');      // 사진 (커밋 안 함)
const TMP          = join(HERE, 'tmp');        // 브라우저 임시 폴더 (커밋 안 함)
export const sleep = ms => new Promise(r => setTimeout(r, ms));

const CHROMES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];

// 결과 모음: ok = true(통과) / false(실패) / null(확인 못 함)
export function makeReport() {
  const results = [];
  return {
    pass: (name, d = '') => results.push({ ok: true, name, d }),
    fail: (name, d = '') => results.push({ ok: false, name, d }),
    skip: (name, d = '') => results.push({ ok: null, name, d }),
    check(cond, name, d = '') { results.push({ ok: !!cond, name, d }); },
    print() {
      const line = r => `${r.ok === null ? '⬜' : r.ok ? '✅' : '❌'} ${r.name}${r.d ? '  (' + r.d + ')' : ''}`;
      console.log('\n=== 확인한 것 ===');
      results.filter(r => r.ok !== null).forEach(r => console.log(line(r)));
      console.log('\n=== 확인하지 못한 것 ===');
      results.filter(r => r.ok === null).forEach(r => console.log(line(r)));
      console.log('\n사진 폴더: ' + SHOTS);
      return results.some(r => r.ok === false) ? 1 : 0;
    },
  };
}

export async function openGame(gameFile) {
  const chromePath = CHROMES.find(existsSync);
  if (!chromePath) throw new Error('크롬/엣지를 찾지 못했어요.');
  if (!existsSync(gameFile)) throw new Error('게임 파일이 없어요: ' + gameFile);
  mkdirSync(SHOTS, { recursive: true });
  rmSync(TMP, { recursive: true, force: true });
  mkdirSync(TMP, { recursive: true });

  const chrome = spawn(chromePath, [
    // 두 번 눌러 연 것과 같은 조건으로 확인 (파일 접근 특별 허용 없음)
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${TMP}`,
    '--autoplay-policy=no-user-gesture-required',
    '--enable-unsafe-swiftshader', '--use-angle=swiftshader',   // 화면 없는 크롬에서도 3D(WebGL) 켜기
    '--window-size=900,650', '--no-first-run', '--no-default-browser-check', 'about:blank',
  ], { stdio: 'ignore' });

  let port;
  for (let i = 0; i < 100 && !port; i++) {
    await sleep(100);
    const f = join(TMP, 'DevToolsActivePort');
    if (existsSync(f)) port = readFileSync(f, 'utf8').split('\n')[0].trim();
  }
  if (!port) { chrome.kill(); throw new Error('크롬이 켜지지 않았어요.'); }

  const tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r, { once: true }));

  let id = 0;
  const waiting = new Map();
  const errors = [];
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); return; }
    if (m.method === 'Runtime.exceptionThrown')
      errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error')
      errors.push(m.params.args.map(a => a.value ?? a.description).join(' '));
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error')
      errors.push(m.params.entry.text + (m.params.entry.url ? ' ' + m.params.entry.url : ''));
  });
  const send = (method, params = {}) => new Promise(r => {
    const n = ++id; waiting.set(n, r); ws.send(JSON.stringify({ id: n, method, params }));
  });

  const page = {
    errors,
    send,
    async run(expr) {
      const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
      if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'JS 오류');
      return r.result?.result?.value;
    },
    async shot(name) {
      const r = await send('Page.captureScreenshot', { format: 'png' });
      const file = join(SHOTS, name + '.png');
      writeFileSync(file, Buffer.from(r.result.data, 'base64'));
      return file;
    },
    // 캔버스 안의 (x, y) 를 진짜 마우스로 누름
    async canvasPoint(x, y) {
      return page.run(`(() => { const b = canvas.getBoundingClientRect();
        return { x: b.left + ${x} * b.width / canvas.width, y: b.top + ${y} * b.height / canvas.height }; })()`);
    },
    async mouseMove(x, y) {
      const p = await page.canvasPoint(x, y);
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
    },
    async click(x, y) {
      const p = await page.canvasPoint(x, y);
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
    },
    close() { ws.close(); chrome.kill(); },
  };

  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
  await send('Page.navigate', { url: pathToFileURL(gameFile).href });
  await sleep(1500);
  return page;
}
