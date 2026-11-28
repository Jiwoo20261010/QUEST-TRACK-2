// 확인 도구: 게임을 진짜 크롬(화면 없는 모드)으로 열고, 키를 눌러 보고, 사진을 찍는다.
// 새 패키지 없이 Node.js 와 컴퓨터에 깔린 크롬만 쓴다.
//
// 사용법 (QUEST-TRACK-2 폴더에서):
//   node week-04/check/check.mjs                 ← 연습 게임 확인
//   node week-04/check/check.mjs week-04/index.html  ← 다른 게임 확인
//
// 사진: week-04/check/shots/   브라우저 임시 폴더: week-04/check/tmp/  (둘 다 커밋 안 함)

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE  = dirname(fileURLToPath(import.meta.url));
const GAME  = resolve(process.argv[2] || join(HERE, '..', 'practice', 'index.html'));
const SHOTS = join(HERE, 'shots');
const TMP   = join(HERE, 'tmp');

const CHROMES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ── 결과 모음 ────────────────────────────────────────────────
const results = [];   // { ok: true|false|null, name, detail }
const pass = (name, detail = '') => results.push({ ok: true,  name, detail });
const fail = (name, detail = '') => results.push({ ok: false, name, detail });
const skip = (name, detail = '') => results.push({ ok: null,  name, detail });
const check = (cond, name, detail) => (cond ? pass : fail)(name, detail);

// ── 크롬 켜기 ────────────────────────────────────────────────
const chromePath = CHROMES.find(existsSync);
if (!chromePath) { console.error('크롬/엣지를 찾지 못했어요.'); process.exit(2); }
if (!existsSync(GAME)) { console.error('게임 파일이 없어요: ' + GAME); process.exit(2); }
mkdirSync(SHOTS, { recursive: true });
rmSync(TMP, { recursive: true, force: true });
mkdirSync(TMP, { recursive: true });

const chrome = spawn(chromePath, [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${TMP}`,
  '--allow-file-access-from-files', '--autoplay-policy=no-user-gesture-required',
  '--window-size=800,600', '--no-first-run', '--no-default-browser-check',
  'about:blank',
], { stdio: 'ignore' });

let port;
for (let i = 0; i < 100 && !port; i++) {
  await sleep(100);
  const f = join(TMP, 'DevToolsActivePort');
  if (existsSync(f)) port = readFileSync(f, 'utf8').split('\n')[0].trim();
}
if (!port) { chrome.kill(); console.error('크롬이 켜지지 않았어요.'); process.exit(2); }

const tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));

// ── 크롬에 명령 보내기 ────────────────────────────────────────
let msgId = 0;
const waiting = new Map();
const pageErrors = [];
ws.addEventListener('message', ev => {
  const m = JSON.parse(ev.data);
  if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); return; }
  if (m.method === 'Runtime.exceptionThrown')
    pageErrors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error')
    pageErrors.push(m.params.args.map(a => a.value ?? a.description).join(' '));
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error')
    pageErrors.push(m.params.entry.text + (m.params.entry.url ? ' ' + m.params.entry.url : ''));
});
const send = (method, params = {}) => new Promise(r => {
  const id = ++msgId; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params }));
});
const run = async expr => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description);
  return r.result?.result?.value;
};
const KEYS = {
  ArrowLeft: 37, ArrowRight: 39, ArrowUp: 38, Space: 32, KeyR: 82,
};
const keyDown = code => send('Input.dispatchKeyEvent', { type: 'keyDown', code, key: code === 'Space' ? ' ' : code === 'KeyR' ? 'r' : code, windowsVirtualKeyCode: KEYS[code] });
const keyUp   = code => send('Input.dispatchKeyEvent', { type: 'keyUp',   code, key: code === 'Space' ? ' ' : code === 'KeyR' ? 'r' : code, windowsVirtualKeyCode: KEYS[code] });
const press = async (code, ms = 80) => { await keyDown(code); await sleep(ms); await keyUp(code); };
const shot = async name => {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  const file = join(SHOTS, name + '.png');
  writeFileSync(file, Buffer.from(r.result.data, 'base64'));
  return file;
};

try {
  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
  await send('Page.navigate', { url: pathToFileURL(GAME).href });
  await sleep(1500);

  // 1. 화면이 뜨는지, 그림이 다 불러와졌는지
  const imgs = await run(`Object.entries(IMG).map(([k,i]) => [k, i.complete && i.naturalWidth > 0])`);
  const badImgs = imgs.filter(([, ok]) => !ok).map(([k]) => k);
  check(badImgs.length === 0, '그림 파일이 모두 불러와짐', badImgs.length ? '안 된 것: ' + badImgs.join(', ') : `${imgs.length}개`);
  const sounds = await run(`Object.entries(SFX).map(([k,a]) => [k, a.readyState >= 2 && !a.error])`);
  const badSnd = sounds.filter(([, ok]) => !ok).map(([k]) => k);
  check(badSnd.length === 0, '소리 파일이 모두 불러와짐 (파일만 확인, 귀로 듣지는 못함)', badSnd.length ? '안 된 것: ' + badSnd.join(', ') : `${sounds.length}개`);
  const shotStart = await shot('1-start');

  // 2. 딸기 개수와 위치
  const info = await run(`({
    total: STRAWBERRY_COUNT, n: strawberries.length, hud: document.getElementById('ui').innerText,
    pos: strawberries.map(s => [s.x, s.y, s.w, s.h]),
    inWall: strawberries.filter(s => [[s.x,s.y],[s.x+s.w-1,s.y],[s.x,s.y+s.h-1],[s.x+s.w-1,s.y+s.h-1]]
              .some(([x,y]) => isSolid(tileAt(x,y)))).length,
    outside: strawberries.filter(s => s.x < 0 || s.y < 0 || s.x+s.w > canvas.width || s.y+s.h > canvas.height).length,
  })`);
  check(info.n === 15, '딸기가 15개', `${info.n}개`);
  check(info.hud.includes('/ 15'), '위쪽 글자가 "/ 15"', info.hud.replace(/\s+/g, ' '));
  check(info.inWall === 0, '땅 속에 박힌 딸기 없음', `${info.inWall}개`);
  check(info.outside === 0, '화면 밖으로 나간 딸기 없음', `${info.outside}개`);
  check(new Set(info.pos.map(p => p.join())).size === info.pos.length, '같은 자리에 겹친 딸기 없음');

  // 3. R 키로 새로 시작하면 위치가 바뀌는지 (3번 해 봄)
  const layouts = [info.pos.map(p => p.join()).sort().join('|')];
  for (let i = 0; i < 3; i++) {
    await press('KeyR'); await sleep(200);
    layouts.push(await run(`strawberries.map(s => [s.x,s.y,s.w,s.h].join()).sort().join('|')`));
  }
  const after = await run(`({ score, lives, n: strawberries.length, left: strawberries.filter(s=>!s.collected).length })`);
  check(new Set(layouts).size === layouts.length, 'R 키마다 딸기 위치가 바뀜', `4번 중 서로 다른 배치 ${new Set(layouts).size}개`);
  check(after.score === 0 && after.lives === 3 && after.left === 15, 'R 키 뒤 점수 0 · 목숨 3 · 딸기 15개', JSON.stringify(after));
  const shotRestart = await shot('2-after-R');

  // 4. 키로 움직이기 · 점프
  await sleep(600);  // 땅에 내려앉을 시간
  const x0 = await run('player.x');
  await keyDown('ArrowRight'); await sleep(300); await keyUp('ArrowRight');
  const x1 = await run('player.x');
  check(x1 > x0, '→ 키로 오른쪽 이동', `${Math.round(x0)} → ${Math.round(x1)}`);
  await keyDown('ArrowLeft'); await sleep(150);
  const face = await run('player.facing'); await keyUp('ArrowLeft');
  check(face === -1, '← 키 누르면 왼쪽을 봄');
  await sleep(500);
  const y0 = await run('player.y');
  await press('Space'); await sleep(120);
  const y1 = await run('player.y');
  await press('Space'); await sleep(60);
  const j = await run('player.jumpsLeft');
  await press('Space');
  const j2 = await run('player.jumpsLeft');
  check(y1 < y0, '스페이스로 점프', `높이 ${Math.round(y0)} → ${Math.round(y1)}`);
  check(j === 0 && j2 === 0, '2단 점프까지만 됨 (세 번째는 안 뜀)');

  // 5. 딸기를 모두 먹으면 클리어 (개구리를 딸기 자리로 옮겨서 확인)
  await press('KeyR'); await sleep(200);
  await run(`(async () => { for (const s of strawberries) { player.x = s.x; player.y = s.y; player.vy = 0;
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); } })()`);
  const win = await run(`({ score, state: gameState, msg: document.getElementById('msg').textContent })`);
  check(win.score === 15 && win.state === 'win', '딸기 15개를 다 먹으면 클리어', `점수 ${win.score}, 상태 ${win.state}, 글자 "${win.msg}"`);
  const shotWin = await shot('3-win');

  // 6. 구멍에 떨어지면 목숨이 줄어드는지
  await press('KeyR'); await sleep(200);
  await run(`player.x = 6 * TS; player.y = 7 * TS; player.vy = 0;`);
  await sleep(800);
  const lost = await run('lives');
  check(lost === 2, '구멍에 떨어지면 목숨 3 → 2', `목숨 ${lost}`);

  // 7. 오류
  check(pageErrors.length === 0, '콘솔 오류 없음', pageErrors.slice(0, 5).join(' / '));

  skip('소리가 실제로 들리는지', '사람이 직접 들어 봐야 함');
  skip('딸기가 손으로 플레이해서 닿을 만한 곳에 있는지', '사진으로만 봄, 직접 끝까지 플레이하지는 않음');
  skip('보기에 어색한지 (색, 크기, 겹침 느낌)', '사진을 보고 판단: ' + [shotStart, shotRestart, shotWin].map(f => f.split(/[\\/]/).pop()).join(', '));
} catch (e) {
  fail('확인 도구가 끝까지 돌지 못함', String(e.message || e));
} finally {
  ws.close();
  chrome.kill();
}

// ── 결과 출력 ───────────────────────────────────────────────
console.log('\n=== 확인한 것 ===');
for (const r of results.filter(r => r.ok !== null))
  console.log(`${r.ok ? '✅' : '❌'} ${r.name}${r.detail ? '  (' + r.detail + ')' : ''}`);
console.log('\n=== 확인하지 못한 것 ===');
for (const r of results.filter(r => r.ok === null))
  console.log(`⬜ ${r.name}${r.detail ? '  (' + r.detail + ')' : ''}`);
console.log('\n사진 폴더: ' + SHOTS);
process.exit(results.some(r => r.ok === false) ? 1 : 0);
