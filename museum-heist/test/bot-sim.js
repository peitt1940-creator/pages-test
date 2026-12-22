// 電腦對電腦快速模擬（用假時鐘加速），看各難度的勝率與每局時間
// 用法：node test/bot-sim.js [每組局數]
import { CONFIG } from '../public/shared/data.js';
import { Match } from '../src/game.js';
import { Bot, DIFFS } from '../src/bot.js';

let fake = 1e12;
const realNow = Date.now;
Date.now = () => fake;
const N = Number(process.argv[2]) || 12;

function play(mode, dThief, dGuard) {
  const per = mode === '2v2' ? 2 : 1;
  const players = new Map(), bots = new Map(), teams = {};
  const add = (team, diff, i) => {
    const id = team[0] + i; const b = new Bot(id, diff); bots.set(id, b);
    players.set(id, { id, name: id, bot: b, connected: true, score: 0, guardCount: 0, stats: {} }); teams[id] = team;
  };
  for (let i = 0; i < per; i++) { add('thief', dThief, i); add('guard', dGuard, i); }
  const room = {
    code: 'SIM', players,
    emitTo(id, ev, data) { players.get(id)?.bot?.onEvent(ev, data); },
    broadcast() {}, playerIds() { return [...players.keys()]; },
  };
  const human = [...players.keys()][0];
  const m = new Match(room, { quiet: true, solo: { humanId: human, team: teams[human], char: teams[human] === 'thief' ? 'mover' : 'captain', mode, diff: dThief, bots, teams } });
  m.start(); clearTimeout(m.phaseTimer);
  m.beginPlay(); m.detach();
  const dt = 1 / CONFIG.tickRate; let acc = 0, steps = 0;
  const R = m.round;
  while (!R.over && steps < CONFIG.roundSeconds * CONFIG.tickRate + 40) {
    fake += dt * 1000; steps++;
    R.tick(dt);
    for (const b of bots.values()) b.update(dt, R);
    acc += dt; if (acc >= 0.1) { acc = 0; R.sendSnapshots(); }
  }
  clearTimeout(m.phaseTimer);
  return { winner: R.winner, secs: Math.round(steps * dt), stolen: R.stolenValue, reason: R.reason };
}

const t0 = realNow();
const rows = [];
for (const mode of ['1v1', '2v2']) {
  for (const [a, b] of [['easy', 'easy'], ['normal', 'normal'], ['hard', 'hard'], ['hard', 'easy'], ['easy', 'hard']]) {
    let tw = 0, secs = 0; const reasons = {};
    for (let i = 0; i < N; i++) { const r = play(mode, DIFFS[a], DIFFS[b]); if (r.winner === 'thief') tw++; secs += r.secs; reasons[r.reason] = (reasons[r.reason] || 0) + 1; }
    rows.push(`${mode} 大盜${DIFFS[a].label} vs 守衛${DIFFS[b].label}：大盜勝 ${tw}/${N}，平均 ${Math.round(secs / N)} 秒  ${JSON.stringify(reasons)}`);
  }
}
console.log(rows.join('\n'));
console.log('耗時', ((realNow() - t0) / 1000).toFixed(1), '秒');
process.exit(0);
