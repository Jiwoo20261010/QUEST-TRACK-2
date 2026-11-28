// 확인 도구: 내 게임 (week-04/index.html, 과녁 사격 훈련장)
// 사용법 (QUEST-TRACK-2 폴더에서):  node week-04/check/my-game.mjs
import { join } from 'node:path';
import { HERE, makeReport, openGame, sleep } from './lib.mjs';

const R = makeReport();
const GAME = join(HERE, '..', 'index.html');
let page;

try {
  page = await openGame(GAME);
  const { run, click, mouseMove, shot } = page;
  const shots = [];

  // 0. 3D 도구가 불러와지고 3D 화면이 그려지는지
  R.check(await run(`typeof THREE !== 'undefined'`), '3D 도구(Three.js) 불러옴 (인터넷)');
  R.check(await run(`!!renderer.getContext()`), '3D 화면(WebGL)이 켜짐');
  const room = await run(`(() => { const g = renderer.getContext(); const px = new Uint8Array(4);
      renderer.render(scene, camera); g.readPixels(10, 10, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px); return Array.from(px); })()`);
  R.check(room[3] > 0, '3D 방(바닥)이 실제로 그려짐', `왼쪽 아래 점 색 rgba(${room.join(',')})`);

  // 1. 파일 불러오기
  const imgs = await run(`Object.entries(IMG).filter(([k,i]) => !(i.complete && i.naturalWidth)).map(([k]) => k)`);
  R.check(imgs.length === 0, '그림 3개가 모두 불러와짐', imgs.join(', '));
  let snds = [];
  for (let i = 0; i < 50; i++) {   // 소리 파일은 늦게 준비될 수 있어서 5초까지 기다림
    snds = await run(`Object.entries(SND).filter(([k,a]) => a.error || a.readyState < 2).map(([k]) => k)`);
    if (!snds.length) break;
    await sleep(100);
  }
  R.check(snds.length === 0, '소리 4개가 모두 불러와짐 (파일만 확인)', snds.join(', '));
  R.check(await run('ctx.imageSmoothingEnabled === false'), '픽셀 그림을 흐리지 않게 그림 (nearest)');
  shots.push(await shot('game-1-title'));
  R.check(await run(`G.state`) === 'title', '첫 화면은 시작 화면');

  // 2. 클릭하면 라운드 1 시작: 화면 글자 + GET READY 목소리 + 라운드 1 목소리
  await click(400, 300);
  await sleep(300);
  R.check(await run('G.state') === 'intro' && await run('G.round') === 1, '클릭하면 ROUND 1 소개 화면');
  shots.push(await shot('game-2-round1-getready'));
  R.check((await run('soundLog')).includes('prepare'), 'GET READY 목소리(Prepare yourself) 재생');
  await sleep(1800);
  R.check((await run('soundLog')).includes('round1'), 'ROUND 1 목소리 재생');
  await sleep(2000);
  R.check(await run('G.state') === 'play', '소개가 끝나면 게임 시작');

  // 로봇이 던지는지: 팔 휘두르는 장면 → 손에서 과녁이 나와 내 쪽으로 날아옴
  R.check(await run('!!robot && robot.position.z < -10'), '앞쪽에 테스트장 로봇이 서 있음', `거리 ${-(await run('robot.position.z'))}`);
  let throwShot = false;
  for (let i = 0; i < 40 && !throwShot; i++) {
    if (await run('arms.some(a => a.throwing && a.t > 0.15 && a.t < 0.3)')) { shots.push(await shot('game-3a-robot-throw')); throwShot = true; }
    else await sleep(30);
  }
  R.check(throwShot, '로봇이 팔을 젖혀 던지는 동작');
  // 쏘지 않고 4초 동안 몇 개 던지는지 (게임 시간 기준, 초당 개수)
  const throwRate = async () => {
    const a = await run('({ t: G.playTime, n: G.throws })');
    await sleep(4000);
    const b = await run('({ t: G.playTime, n: G.throws })');
    return (b.n - a.n) / Math.max(0.01, b.t - a.t);
  };
  const rate1 = await throwRate();
  // 새로 던진 과녁 하나를 골라 따라가 봄: 로봇 손 → 날아감 → 멈춰 떠 있음 → 떨어짐
  const n0 = await run('G.throws');
  for (let i = 0; i < 120 && await run('G.throws') === n0; i++) await sleep(25);
  await run('window.__watch = G.targets[G.targets.length - 1]');
  const t0 = await run(`(t => t && { z: t.mesh.position.z, stage: t.stage || 'fly' })(window.__watch)`);
  R.check(t0 && t0.z < -9, '과녁이 로봇 손에서 출발', t0 ? `출발 거리 ${(-t0.z).toFixed(1)}` : '과녁 없음');
  for (let i = 0; i < 60 && await run(`window.__watch.stage !== 'hold'`); i++) await sleep(50);
  await sleep(150);
  const h1 = await run(`(t => ({ d: t.mesh.position.distanceTo(t.hover), p: t.mesh.position.toArray() }))(window.__watch)`);
  await sleep(300);
  const h2 = await run(`(t => ({ stage: t.stage, p: t.mesh.position.toArray() }))(window.__watch)`);
  const moved = Math.hypot(h1.p[0] - h2.p[0], h1.p[1] - h2.p[1], h1.p[2] - h2.p[2]);
  R.check(h1.d < 0.2 && moved < 0.2, '날아간 과녁이 멈출 자리에 잠깐 떠 있음 (에임 트레이너처럼)', `멈출 자리와 거리 ${h1.d.toFixed(2)}, 0.3초 동안 움직임 ${moved.toFixed(2)}`);
  shots.push(await shot('game-3-playing'));
  // 못 맞히면 떨어져 사라짐
  for (let i = 0; i < 80 && await run(`G.targets.includes(window.__watch) && window.__watch.stage !== 'fall'`); i++) await sleep(50);
  const fell = await run(`window.__watch.stage === 'fall' || !G.targets.includes(window.__watch)`);
  for (let i = 0; i < 60 && await run(`G.targets.includes(window.__watch)`); i++) await sleep(50);
  R.check(fell && !(await run(`G.targets.includes(window.__watch)`)), '못 맞히면 떨어져 사라짐');

  // 3. 총이 마우스를 따라 돌아감
  // 총이 가리키는 방향 (왼쪽이면 x 가 음수, 오른쪽이면 양수)
  const gunDir = `new THREE.Vector3(0, 0, 1).applyQuaternion(gun.getWorldQuaternion(new THREE.Quaternion())).x`;
  await mouseMove(100, 250); await sleep(500);
  const aLeft = await run(gunDir);
  shots.push(await shot('game-3b-aim-left'));
  await mouseMove(720, 150); await sleep(500);
  const aRight = await run(gunDir);
  shots.push(await shot('game-3c-aim-right'));
  R.check(aLeft < -0.2 && aRight > aLeft + 0.25, '총이 마우스 쪽으로 돌아감', `왼쪽 조준 ${aLeft.toFixed(2)}, 오른쪽 조준 ${aRight.toFixed(2)}`);
  const m = await run(`(() => { const v = muzzleWorld().project(camera); return { x: (v.x + 1) / 2 * W, y: (1 - v.y) / 2 * H }; })()`);
  R.check(m.x > 400 && m.y > 250, '총이 화면 오른쪽 아래에 있음', `총구 화면 위치 (${Math.round(m.x)}, ${Math.round(m.y)})`);

  // 4. 빈 곳 클릭 = 빗맞음, 과녁 클릭 = 맞힘
  const before = await run('({ hits: G.hits, shots: G.shots, n: soundLog.length })');
  const empty = await run(`(() => { for (let y = 80; y < 300; y += 20) for (let x = 20; x < W; x += 20)
      if (G.targets.every(t => Math.hypot(t.sx-x, t.sy-y) > t.sr + 30)) return {x, y}; })()`);
  await click(empty.x, empty.y); await sleep(50);
  const afterMiss = await run('({ hits: G.hits, shots: G.shots, laser: soundLog.slice(-1)[0] })');
  R.check(afterMiss.shots === before.shots + 1 && afterMiss.hits === before.hits, '빈 곳을 쏘면 빗맞음으로 셈');
  R.check(afterMiss.laser === 'laser', '쏠 때 레이저 소리');

  const hitOnce = async () => {
    for (let i = 0; i < 40; i++) {
      // 다 커진 과녁만 (막 나타난 과녁은 아직 작음)
      const t = await run(`(t => t ? {x: t.sx, y: t.sy} : null)(G.targets.find(t => t.stage === 'hold' && t.age < t.life - 0.1))`);
      if (t && await run(`G.state`) === 'play') { await click(t.x, t.y); return true; }
      await sleep(60);
    }
    return false;
  };
  await hitOnce(); await sleep(50);
  R.check(await run('G.hits') === before.hits + 1, '과녁을 쏘면 맞힘 +1');
  const pop = await run('G.popups.length ? G.popups[G.popups.length - 1].text : ""');
  R.check(/^\d+ms$/.test(pop) && parseInt(pop) < 1000 && (await run('soundLog')).includes('hit'), '맞히면 반응 속도(멈춘 뒤부터 ms)가 뜨고 틱 소리', `"${pop}"`);
  shots.push(await shot('game-4-after-shot'));

  // 5. 라운드 1 목표를 채우면 클리어 → ROUND 2 (더 어려움, GET READY + Round 2 목소리)
  let sawCombo = false;
  while (await run('G.state') === 'play') {
    await hitOnce(); await sleep(30);
    if (await run('G.timeLeft') < 2) await run('G.timeLeft = 20');   // 도구가 앞에서 시간을 많이 써서 시간만 늘려 줌
    if (!sawCombo && await run('G.combo') >= 3) { sawCombo = true; shots.push(await shot('game-4b-combo')); }
  }
  R.check(await run('G.bestCombo') >= 3, '연속으로 맞히면 COMBO 가 올라감', `최고 콤보 ×${await run('G.bestCombo')}`);
  R.check(await run('G.state') === 'clear', '목표만큼 맞히면 ROUND CLEAR');
  shots.push(await shot('game-5-clear'));
  await sleep(1800);
  R.check(await run('G.round') === 2 && await run('G.state') === 'intro', 'ROUND 2 로 올라감');
  shots.push(await shot('game-6-round2'));
  await sleep(2000);
  R.check((await run('soundLog')).includes('speech:Round 2'), 'ROUND 2 목소리 재생 요청 (브라우저 목소리)');
  const hard = await run('ROUNDS.every((r, i) => i === 0 || (r.size < ROUNDS[i-1].size && r.goal >= ROUNDS[i-1].goal && r.life < ROUNDS[i-1].life))');
  R.check(hard, '라운드마다 과녁이 작아지고, 빨리 사라지고, 목표가 늘어남');

  // 6. 시간 초과 → 실패 → 클릭하면 같은 라운드 다시
  for (let i = 0; i < 50 && await run('G.state') !== 'play'; i++) await sleep(100);  // 소개가 끝날 때까지

  // 타이머: 넉넉함(초록) → 10초 이하(노랑 HURRY) → 5초 이하(빨강 DANGER + 삑 + 화면 가장자리 빨강)
  R.check(await run('timerLevel()') === 'ok', '시간이 넉넉하면 타이머 초록');
  await run('G.timeLeft = 8.4'); await sleep(150);
  R.check(await run('timerLevel()') === 'warn', '10초 이하면 노란 경고(HURRY)');
  shots.push(await shot('game-7a-timer-warn'));
  const beepsBefore = await run(`soundLog.filter(s => s === 'beep').length`);
  await run('G.timeLeft = 4.3'); await sleep(1400);
  R.check(await run('timerLevel()') === 'danger', '5초 이하면 빨간 위험(DANGER)');
  const beeps = await run(`soundLog.filter(s => s === 'beep').length`) - beepsBefore;
  R.check(beeps >= 2, '위험 구간에서 1초마다 삑 소리', `${beeps}번`);
  shots.push(await shot('game-7b-timer-danger'));

  await run('G.timeLeft = 0.05'); await sleep(200);
  R.check(await run('G.state') === 'fail' && await run('G.failReason') === 'time', '시간이 다 되면 실패 화면 (시간 초과)');
  R.check((await run('soundLog')).includes('speech:Mission failed'), 'MISSION FAILED 목소리 재생 요청');
  await sleep(600);
  shots.push(await shot('game-7-fail'));
  await sleep(900); await click(400, 300); await sleep(200);
  R.check(await run('G.state') === 'intro' && await run('G.round') === 2 && await run('G.hits') === 0, '실패 후 클릭하면 같은 라운드 다시');

  // 7. ROUND 2(다시 하는 중) → 3 → 4 를 실제로 쏴서 끝까지 깨기
  const playRound = async () => {
    for (let i = 0; i < 60 && await run('G.state') !== 'play'; i++) await sleep(100);
    while (await run('G.state') === 'play') {
      if (!await hitOnce()) break;
      await sleep(30);
      if (await run('G.timeLeft') < 2) await run('G.timeLeft = 20');   // 도구가 느려서 시간만 늘려 줌
    }
  };
  await playRound();                                  // ROUND 2
  for (const n of [3, 4]) {
    for (let i = 0; i < 40 && await run('G.round') !== n; i++) await sleep(100);   // 다음 라운드가 될 때까지
    let said = false;   // 3D 가 느리게 돌면 게임 시간도 느려서, 목소리가 나올 때까지 6초까지 기다림
    for (let i = 0; i < 60 && !said; i++) { said = (await run('soundLog')).includes('speech:Round ' + n); if (!said) await sleep(100); }
    R.check(said, `ROUND ${n} 목소리 재생 요청`);
    if (n === 4) {
      for (let i = 0; i < 60 && await run('G.state') !== 'play'; i++) await sleep(100);
      await sleep(600);
      shots.push(await shot('game-6b-round4-rapid'));
      const rate4 = await throwRate();
      R.check(rate4 > rate1 * 1.8, '라운드가 오를수록 던지는 속도가 빨라짐', `ROUND 1: 초당 ${rate1.toFixed(1)}개 → ROUND 4: 초당 ${rate4.toFixed(1)}개`);
      const armCount = await run('({ r: throwArm.count || 0, l: otherArm.count || 0 })');
      R.check(armCount.r > 0 && armCount.l > 0, 'ROUND 3 부터 양팔로 번갈아 던짐', `오른팔 ${armCount.r}번, 왼팔 ${armCount.l}번`);
      // 너무 많이 던지지 않음: 2초 동안 멈춰 떠 있는 과녁 수가 라운드 설정(2개)을 넘지 않는지
      let maxHold = 0;
      for (let i = 0; i < 20; i++) {
        maxHold = Math.max(maxHold, await run(`G.targets.filter(t => t.stage !== 'fall').length`));
        if (i === 10) shots.push(await shot('game-6c-spread'));
        await sleep(100);
      }
      R.check(maxHold >= 1 && maxHold <= await run('cfg().count'), '과녁이 너무 많지 않음 (ROUND 4 도 동시에 2개까지)', `가장 많을 때 ${maxHold}개`);

      // 과녁이 화면 곳곳에 멈추는지: 지금까지 멈춘 자리를 화면 9칸(3×3)으로 나눠 봄
      const hv = await run('hoverLog');
      const cells = new Set(hv.map(([x, y]) => `${Math.min(2, Math.floor((x + 0.85) / 0.57))},${Math.min(2, Math.floor((y + 0.25) / 0.317))}`));
      R.check(cells.size >= 8, '과녁이 화면 곳곳에 멈춤 (9칸 중)', `${hv.length}개 던짐 → ${cells.size}칸`);
      const jumps = hv.slice(1).map((p, i) => Math.hypot(p[0] - hv[i][0], p[1] - hv[i][1]));
      const farRatio = jumps.filter(j => j > 0.6).length / Math.max(1, jumps.length);
      R.check(farRatio > 0.8, '바로 전 과녁과 다른 곳에 나옴 (예측하기 어렵게)', `${Math.round(farRatio * 100)}% 가 화면 멀리 떨어진 곳`);
    }
    await playRound();
  }
  R.check(await run('G.state') === 'win', 'ROUND 4 를 깨면 마지막 화면');
  R.check((await run('G.rank')).includes('VICTORY'), '끝까지 깨면 VICTORY', await run('G.rank'));
  const vlog = await run('soundLog');
  R.check(vlog.includes('speech:Victory') || vlog.includes('flawless'), 'VICTORY 목소리 재생 요청');

  // 전체 통계
  const st = await run(`({ rows: G.stats.filter(Boolean).length, tries: G.tries.join(','),
    sumHits: G.stats.reduce((a, s) => a + s.hits, 0), goals: ROUNDS.reduce((a, r) => a + r.goal, 0),
    totalHits: G.totalHits, totalShots: G.totalShots, play: G.playTime, best: G.bestReact,
    allReact: G.stats.every(s => s.react > 0) })`);
  R.check(st.rows === 4, '통계에 라운드 4개가 다 있음', `${st.rows}줄`);
  R.check(st.sumHits === st.goals && st.totalHits === st.goals, '라운드별 맞힘 합 = 전체 맞힘', `${st.sumHits} / ${st.totalHits}`);
  R.check(st.tries === '1,2,1,1', '죽은 횟수 기록 (ROUND 2 에서 1번 죽음)', `라운드별 시도: ${st.tries}`);
  R.check(st.play > 0 && st.best > 0 && st.allReact, '플레이 시간 · 반응 속도 기록', `총 ${st.play.toFixed(1)}초, 가장 빠른 반응 ${st.best.toFixed(2)}초`);
  await sleep(1700);
  shots.push(await shot('game-8-victory-stats'));

  // 등급: 100% 만 FLAWLESS, 나머지는 모두 VICTORY
  for (const [acc, want, sound] of [[100, 'FLAWLESS VICTORY', 'flawless'], [90, 'VICTORY', 'speech:Victory'], [40, 'VICTORY', 'speech:Victory']]) {
    await run(`soundLog.length = 0; G.totalShots = 100; G.totalHits = ${acc}; G.round = ROUNDS.length; roundCleared();`);
    await sleep(200);
    const r = await run('({ rank: G.rank, log: soundLog.join(",") })');
    R.check(r.rank === want && r.log === sound, `명중률 ${acc}% → ${want} + 목소리`, `${r.rank} / 소리: ${r.log}`);
    if (acc === 100) { await sleep(1600); shots.push(await shot('game-9-flawless-stats')); }
  }

  // 8. 명중률 70% 미만이면 목표를 채워도 실패
  await run('startRound(1)');
  for (let i = 0; i < 80 && await run('G.state') !== 'play'; i++) await sleep(100);
  const goal1 = await run('cfg().goal');
  await run(`G.hits = ${goal1 - 1}; G.shots = ${goal1 + 5};`);   // 빗맞힘이 많은 상태로 만들기
  shots.push(await shot('game-10a-low-acc-hud'));
  await hitOnce(); await sleep(150);
  const lowAcc = await run('({ state: G.state, why: G.failReason, acc: roundAcc() })');
  R.check(lowAcc.state === 'fail' && lowAcc.why === 'acc', `명중률 ${await run('PASS_ACC')}% 미만이면 목표를 채워도 MISSION FAILED`, `명중률 ${lowAcc.acc}% → ${lowAcc.state} (${lowAcc.why})`);
  await sleep(700);
  shots.push(await shot('game-10b-fail-low-acc'));
  await sleep(300); await click(400, 300); await sleep(200);
  for (let i = 0; i < 80 && await run('G.state') !== 'play'; i++) await sleep(100);
  await run(`G.hits = ${goal1 - 1}; G.shots = ${goal1};`);        // 명중률 넉넉한 상태
  await hitOnce(); await sleep(150);
  const okAcc = await run('({ state: G.state, acc: roundAcc() })');
  R.check(okAcc.state === 'clear', `명중률 ${await run('PASS_ACC')}% 이상이면 통과`, `명중률 ${okAcc.acc}% → ${okAcc.state}`);

  // 9. 오류
  R.check(page.errors.length === 0, '콘솔 오류 없음', page.errors.slice(0, 5).join(' / '));

  R.skip('소리가 실제로 들리는지', '사람이 직접 들어 봐야 함');
  R.skip('ROUND 2~4 · VICTORY · MISSION FAILED 목소리가 실제로 나오고 파일 목소리와 비슷한지',
    '브라우저 목소리는 화면 없는 크롬에서 확인 못 함 (여기서 고른 목소리: ' + (await run('announcer ? announcer.name : "없음"')) + ')');
  R.skip('사람 손으로 했을 때 난이도가 알맞은지', '도구는 과녁 위치를 바로 알아서 사람보다 훨씬 빠름');
  R.skip('보기에 어색한지', '사진을 보고 판단: ' + shots.map(f => f.split(/[\\/]/).pop()).join(', '));
} catch (e) {
  R.fail('확인 도구가 끝까지 돌지 못함', String(e.message || e));
} finally {
  page?.close();
}
process.exit(R.print());
