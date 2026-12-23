import { h, chip, avatar, timerEl, fmt, syncList, fit } from '/js/ui.js';
import { say, hush, pick } from '/js/voice.js';
import { LINES } from '/games/clapback/lines.js';
import { kick, burst, ring, lines, flash, confetti, countUp, flip, at, rems, INK } from '/js/juice.js';

const keyOf = (g) => (g.matchup ? `${g.phase}:${g.matchup.id}` : `${g.phase}:${g.round}`);

// ---- timeline ---------------------------------------------------------------
// Each screen runs a short script of sounds, voice lines and entrances. A new
// screen cancels whatever the old one still had queued.

let run = 0;
const pending = [];
function later(ms, fn) {
  pending.push(setTimeout(fn, ms));
}
const sleep = (ms) => new Promise((r) => later(ms, r));
function cancel() {
  run += 1;
  pending.splice(0).forEach(clearTimeout);
  hush();
}
// Roughly how long a room needs to read an answer off the screen.
const readTime = (text) => Math.min(3200, 900 + String(text || '').length * 38);

// Says the line, or waits a beat when the voice is off.
async function speak(text, beat) {
  if (!(await say(text))) await sleep(beat);
}

export function render(stage, state, api) {
  const g = state.game;
  const key = `cb:${keyOf(g)}`;
  if (stage.dataset.key !== key) {
    cancel();
    stage.dataset.key = key;
    stage.className = `stage cb cb-p-${g.phase}`;
    const view = build(g, api);
    stage.replaceChildren(view.el);
    patch(stage, g);
    fit(stage);
    // Overlays go in after fit so they never count as overflow.
    if (view.banner) stage.append(view.banner);
    direct(stage, g, api.sfx, { ...view, api });
    return;
  }
  patch(stage, g, api.sfx);
}

function build(g, api) {
  switch (g.phase) {
    case 'howto': return { el: howTo() };
    case 'intro': return { el: intro(g) };
    case 'write': return { el: write(g) };
    case 'vote': return { el: duel(g) };
    case 'reveal': return duelReveal(g);
    case 'scores': return { el: scores(g) };
    case 'fvote': return { el: finalVote(g) };
    case 'freveal': return finalReveal(g);
    case 'over': return { el: over(g, api) };
    default: return { el: h('div') };
  }
}

function direct(stage, g, sfx, view) {
  const my = run;
  const live = () => my === run;
  if (g.phase === 'howto') {
    howToScript(stage, sfx, live, view.api);
  } else if (g.phase === 'intro') {
    sfx.whoosh();
    later(250, () => sfx.pop());
    later(330, () => impact(stage, stage.querySelector('.cb-title'), sfx));
    later(400, () => say(pick(LINES.intro[g.round])));
  } else if (g.phase === 'write') {
    sfx.go();
    (async () => {
      await sleep(500);
      if (!live()) return;
      if (g.round === 3) {
        await speak(pick(LINES.pileOn), 0);
        if (live()) say(g.prompt);
      } else say(pick(LINES.write));
    })();
  } else if (g.phase === 'vote') {
    voteScript(stage, g, sfx, live);
  } else if (g.phase === 'reveal') {
    revealScript(stage, g, sfx, view);
  } else if (g.phase === 'scores') {
    scoresScript(stage, g, sfx, live);
  } else if (g.phase === 'fvote') {
    sfx.whoosh();
    g.final.answers.forEach((_, i) => later(450 + i * 120, () => sfx.drop(i)));
    (async () => {
      await sleep(400);
      if (!live()) return;
      await speak(g.final.prompt, 0);
      if (live()) say(pick(LINES.fvote));
    })();
  } else if (g.phase === 'freveal') {
    sfx.reveal();
    const sweep = g.final.rows.find((r) => r.tag === 'CLAPBACK');
    const fav = g.final.rows.find((r) => r.top);
    // Points roll up on every tile, then the favorite gets its moment.
    const tiles = stage.querySelectorAll('.cb-tile');
    g.final.rows.forEach((r, i) => later(700 + i * 90, () => countUp(tiles[i].querySelector('.cb-tile-points'), 0, r.points, {
      dur: 600, fmt: (n) => `+${fmt(n)}`, onTick: r === fav ? (p) => sfx.count(p) : null,
    })));
    later(1500, () => g.final.rows.forEach((r, i) => {
      if (!r.top) return;
      const [x, y] = at(tiles[i]);
      burst(x, y, { n: 22, speed: 24, colors: [INK.yellow, INK.red, INK.paper], size: 0.6 });
      ring(x, y, { color: INK.yellow, radius: 10 });
      kick(tiles[i], { s: 2.4, r: 30 });
    }));
    if (sweep) {
      later(FINAL_TB * 1000 + 350, () => slamFx(stage));
      later(FINAL_TB * 1000 + 150, () => sfx.slam());
      later(FINAL_TB * 1000 + 950, () => say(pick(LINES.sweep)));
    } else if (fav) {
      later(2200, () => say(pick(LINES.favorite)));
    }
  } else if (g.phase === 'over') {
    sfx.win();
    later(510, () => impact(stage, stage.querySelector('.cb-winner'), sfx, 1.4));
    later(560, () => confetti());
    later(1150, () => stage.querySelectorAll('.cb-champ').forEach((el, i) => kick(el, { y: -16, r: i % 2 ? 50 : -50 })));
    later(2900, () => confetti({ n: 40, rain: 0 }));
    const winners = g.board.filter((r) => r.rank === 1);
    later(1200, () => say(winners.length === 1 ? pick(LINES.over) : pick(LINES.overTie)));
  }
}

// Prompt first, read aloud. The answers are not read (that would need live,
// paid voice generation), they land on beats the room can read along to.
async function voteScript(stage, g, sfx, live) {
  const m = g.matchup;
  const sides = stage.querySelectorAll('.cb-side');
  const vs = stage.querySelector('.cb-vs');
  const land = (el) => {
    el.classList.add('in');
    sfx.pop();
    // The slap animation touches down about a quarter second in.
    later(250, () => {
      const card = el.querySelector('.cb-answer');
      sfx.thud();
      puff(card);
      kick(card, { q: 1.5 });
      kick(stage.firstElementChild, { y: 3 });
    });
  };
  // Safety net: the cards show up even if a step below stalls.
  later(9000, () => [...sides, vs].forEach((el) => el.classList.add('in')));
  sfx.whoosh();
  await sleep(500);
  if (!live()) return;
  await speak(m.prompt, 400);
  if (!live()) return;
  land(sides[0]);
  await sleep(readTime(m.answers[0]));
  if (!live()) return;
  vs.classList.add('in');
  await speak(pick(LINES.or), 300);
  if (!live()) return;
  land(sides[1]);
}

function revealScript(stage, g, sfx, view) {
  const m = g.matchup;
  const { tp, tb, drops } = view.times;
  later(400, () => sfx.pop());
  // Each vote lands with a tick one step higher, a few scraps in the voter's
  // color, and the card takes the hit.
  drops.forEach((v, n) => later(v.d * 1000 + 260, () => {
    sfx.drop(n);
    burst(...at(v.el), { n: 6, speed: 12, colors: [v.color, INK.paper], size: 0.4, life: 0.5 });
    kick(v.el.closest('.cb-answer'), { y: 5, r: (Math.random() - 0.5) * 14, q: 0.9 });
  }));
  // Points roll up. Only the bigger number ticks, so two counters never fight.
  later(tp * 1000, () => {
    sfx.reveal();
    const loud = m.sides[0].points >= m.sides[1].points ? 0 : 1;
    m.sides.forEach((s, i) => countUp(stage.querySelector(`.cb-side.s${i} .cb-points`), 0, s.points, {
      dur: 650, fmt: (n) => `+${fmt(n)}`, onTick: i === loud ? (p) => sfx.count(p) : null,
    }));
  });
  if (m.winner >= 0) {
    later(tp * 1000 + 180, () => {
      const side = stage.querySelector(`.cb-side.s${m.winner}`);
      const [x, y] = at(side.querySelector('.cb-answer'));
      burst(x, y, { n: 28, speed: 28, colors: [INK.yellow, INK.red, INK.paper], size: 0.7 });
      ring(x, y, { color: INK.yellow, radius: 14, dur: 480 });
      const who = side.querySelector('.cb-author .chip');
      kick(who, { y: -12, r: -60 });
      who.querySelector('.avatar').classList.add('party');
    });
  }
  const knockout = m.sides.some((s) => s.tag === 'CLAPBACK');
  const stamped = m.sides.some((s) => s.tag && s.tag !== 'CLAPBACK');
  if (knockout) {
    later(tb * 1000 + 150, () => sfx.slam());
    later(tb * 1000 + 350, () => slamFx(stage));
  } else if (stamped) {
    later(tb * 1000, () => sfx.stamp());
    later(tb * 1000 + 200, () => {
      const stamp = stage.querySelector('.cb-stamp');
      if (!stamp) return;
      ring(...at(stamp), { color: INK.red, radius: 6 });
      kick(stamp.closest('.cb-answer'), { q: 1.4, y: 4 });
    });
  }
  let pool = null;
  if (knockout) pool = LINES.knockout;
  else if (m.kind === 'forfeit') pool = LINES.forfeit;
  else if (LINES[m.kind] && m.kind !== 'vote') pool = LINES[m.kind];
  else if (m.winner >= 0 && Math.random() < 0.6) pool = LINES.win;
  if (pool) later((tb + (knockout ? 0.8 : 0.3)) * 1000, () => say(pick(pool)));
}

function patch(stage, g, sfx) {
  if (g.phase === 'write') {
    const finished = g.writers.filter((p) => p.done).length;
    syncList(
      stage.querySelector('[data-writers]'),
      g.writers,
      (p) => p.id,
      (p) => chip(p, 'cb-writer'),
      (el, p) => {
        const was = el.classList.contains('done');
        el.classList.toggle('done', p.done);
        // Finished while we were watching: the chip jumps and the note climbs.
        if (p.done && !was && el.dataset.seen) {
          sfx.done(finished - 1);
          burst(...at(el), { n: 10, speed: 14, colors: [p.color, INK.yellow, INK.paper], size: 0.45 });
          kick(el, { y: -10, r: (Math.random() - 0.5) * 120, s: 1.5 });
        }
        el.dataset.seen = '1';
      },
    );
  }
}

// ---- hits -------------------------------------------------------------------
// Shared reactions. Each pairs a sound with something on screen, on the same beat.

// Something heavy landed: a thud, lines flying out, and the whole view takes it.
function impact(stage, el, sfx, power = 1) {
  if (!el || !el.isConnected) return;
  const [x, y] = at(el);
  const box = el.getBoundingClientRect();
  const radius = rems(Math.min(box.width, box.height) * 0.55);
  sfx.thud();
  lines(x, y, { n: 14, radius, len: 4 + 3 * power, color: INK.yellow });
  ring(x, y, { color: INK.red, radius: radius * 1.6 });
  kick(stage.firstElementChild, { y: 7 * power });
}

// Dust from under a card that just got slapped down.
function puff(card) {
  for (const ax of [0.08, 0.92]) {
    const [x, y] = at(card, ax, 1);
    burst(x, y, { n: 6, speed: 11, colors: [INK.paper, INK.dust], size: 0.38, up: 0.15, life: 0.5 });
  }
}

// The clean sweep. Everything at once.
function slamFx(stage) {
  const [x, y] = at(stage);
  flash(INK.paper, 0.55);
  lines(x, y, { n: 22, radius: 17, len: 15, color: INK.yellow, dur: 420, width: 0.5 });
  ring(x, y, { color: INK.paper, radius: 34, dur: 600, width: 1.4 });
  burst(x, y, { n: 70, speed: 46, size: 0.9, life: 1.3 });
  kick(document.querySelector('.top'), { y: 9, r: 20 });
}

// ---- screens ----------------------------------------------------------------

const promptEl = (text) => h('div', { class: 'cb-prompt' },
  h('div', { class: 'cb-prompt-text display' }, text));

// ---- how to play ----
// One slide per narration line. Each slide is a little picture of the step.
function howTo() {
  const mini = (cls, text) => h('div', { class: `cb-mini ${cls}` }, text);
  const slides = [
    [h('h1', { class: 'cb-title display' }, 'How to play')],
    [h('div', { class: 'cb-ht-phone' }, mini('q', 'A terrible name for a strip club'), mini('field', 'type here_'))],
    [h('div', { class: 'cb-ht-duel' }, mini('a', 'Answer one'), h('span', { class: 'cb-vs display in' }, 'vs'), mini('a', 'Answer two'))],
    [h('div', { class: 'cb-ht-duel' }, mini('a win', 'Every vote'), h('span', { class: 'cb-ht-stamp display' }, 'Clapback!'))],
    [h('div', { class: 'cb-ht-rounds' }, h('b', { class: 'display' }, '1\u00d7'), h('b', { class: 'display' }, '2\u00d7'), h('b', { class: 'display' }, '3\u00d7'))],
    [h('h1', { class: 'cb-title display' }, 'Grab your phone')],
  ];
  return h('div', { class: 'cb-howto' },
    h('div', { class: 'cb-ht-slides' }, slides.map((kids, i) =>
      h('div', { class: 'cb-ht-slide', 'data-i': i }, kids, h('p', { class: 'cb-ht-text' }, LINES.howto[i])))),
    h('p', { class: 'cb-ht-skip' }, 'Space or Skip to jump ahead'));
}

async function howToScript(stage, sfx, live, api) {
  const slides = stage.querySelectorAll('.cb-ht-slide');
  for (let i = 0; i < slides.length; i++) {
    if (!live()) return;
    slides.forEach((s, j) => s.classList.toggle('on', j === i));
    sfx.whoosh();
    await speak(LINES.howto[i], 400);
    await sleep(i === slides.length - 1 ? 300 : 700);
  }
  if (live() && api) api.game({ a: 'skip' });
}

function intro(g) {
  return h('div', { class: 'cb-intro' },
    h('h1', { class: 'cb-title display grad' }, g.roundName),
    g.blurb && h('p', { class: 'cb-blurb' }, g.blurb));
}

function write(g) {
  return h('div', { class: 'cb-write' },
    g.round === 3 ? promptEl(g.prompt) : h('h1', { class: 'cb-title display grad' }, 'Get typing'),
    timerEl(g, 'big'),
    h('div', { class: 'cb-writers', 'data-writers': '' }));
}

function sizeClass(text) {
  if (text == null) return 'blank';
  if (text.length > 42) return 'long';
  if (text.length <= 22) return 'short';
  return '';
}

function bubble(text, i, extra) {
  return h('div', { class: `cb-answer a${i} ${sizeClass(text)}` },
    h('div', { class: 'cb-answer-text' }, text == null ? 'No answer' : text),
    extra);
}

function duel(g) {
  const m = g.matchup;
  return h('div', { class: 'cb-duel is-vote' },
    promptEl(m.prompt),
    h('div', { class: 'cb-answers' },
      h('div', { class: 'cb-side s0' }, bubble(m.answers[0], 0), h('div', { class: 'cb-under' })),
      h('div', { class: 'cb-vs display' }, 'vs'),
      h('div', { class: 'cb-side s1' }, bubble(m.answers[1], 1), h('div', { class: 'cb-under' }))),
    h('div', { class: 'cb-foot' }, timerEl(g)));
}

// The cards say who won. A line is only needed when nobody did.
const VERDICT = { tie: 'Tie', jinx: 'Jinx', novotes: 'No votes', empty: 'Nobody answered' };

function duelReveal(g) {
  const m = g.matchup;
  // Voter tags land one at a time, alternating sides, so the winner is not
  // obvious until the last few drop.
  const queues = m.sides.map((s) => s.voters.map((v) => ({ v })));
  const drops = []; // every vote in landing order: when, which chip, whose color
  let d = 1.1;
  for (let k = 0; queues[0].length || queues[1].length; k++) {
    const q = queues[k % 2].length ? queues[k % 2] : queues[1 - (k % 2)];
    const item = q.shift();
    item.v.d = d;
    drops.push(item.v);
    d += 0.18;
  }
  const tp = Math.max(2.3, d + 0.25); // points and win/lose
  const tb = tp + 0.7; // stamp or banner
  const knockout = m.sides.findIndex((s) => s.tag === 'CLAPBACK');

  const side = (s, i) => {
    const cls = ['cb-side', `s${i}`];
    if (m.winner === i) cls.push('win');
    else if (m.winner >= 0) cls.push('lose');
    const stamp = s.tag && s.tag !== 'CLAPBACK' && h('div', { class: 'cb-stamp display' }, s.tag);
    // Each vote is a chip in the voter's color that drops onto the answer.
    const votes = h('div', { class: 'cb-voters' }, s.voters.map((v) => {
      v.el = h('span', { class: 'cb-voter', style: `--d:${v.d.toFixed(2)}s` }, chip(v));
      return v.el;
    }));
    return h('div', { class: cls.join(' ') },
      bubble(s.text, i, [h('div', { class: 'cb-points' }, `+${fmt(s.points)}`), stamp, votes]),
      h('div', { class: 'cb-under' },
        h('span', { class: 'cb-by' }, 'by'),
        h('div', { class: 'cb-author' }, chip(s.author)),
        h('span', { class: 'cb-count' }, `${s.voters.length} ${s.voters.length === 1 ? 'vote' : 'votes'}`)));
  };

  const el = h('div', { class: `cb-duel is-reveal ${knockout >= 0 ? 'knock' : ''}`, style: `--tp:${tp.toFixed(2)}s;--tb:${tb.toFixed(2)}s` },
    promptEl(m.prompt),
    h('div', { class: 'cb-answers' },
      side(m.sides[0], 0),
      h('div', { class: 'cb-vs display' }, 'vs'),
      side(m.sides[1], 1)),
    h('div', { class: 'cb-foot' }, VERDICT[m.kind] && h('div', { class: 'cb-verdict display' }, VERDICT[m.kind])));

  // The rare one. Full-width banner across the whole screen.
  const banner = knockout >= 0 && bannerEl(tb, `${m.sides[knockout].author.name} took every vote`);

  return { el, banner, times: { tp, tb, drops } };
}

const barWidth = (score, max) => `${Math.max(1.5, (score / max) * 100).toFixed(1)}%`;

// `old` draws the board as it stood when the round began: that order, those
// scores, those ranks. The scoreboard starts there so the room can watch the
// new points move everybody.
function boardRows(board, old = false) {
  const max = Math.max(1, ...board.map((r) => r.score));
  const was = (r) => r.score - (r.delta || 0);
  const rows = old ? [...board].sort((a, b) => was(b) - was(a)) : board;
  const score = (r) => (old ? was(r) : r.score);
  const rank = (r) => (old ? 1 + rows.filter((x) => was(x) > was(r)).length : r.rank);
  return h('div', { class: 'cb-board' }, rows.map((r, i) =>
    h('div', { class: 'cb-row', 'data-id': r.id, style: `--i:${i};--c:${r.color}` },
      h('span', { class: 'cb-rank display' }, rank(r)),
      h('span', { class: 'cb-row-who' }, avatar(r), h('span', { class: 'cb-row-name' }, r.name)),
      h('span', { class: 'cb-row-bar' }, h('span', { style: `width:${barWidth(score(r), max)}` })),
      h('span', { class: 'cb-row-score display' }, fmt(score(r))),
      h('span', { class: 'cb-row-delta' }, r.delta ? `+${fmt(r.delta)}` : ''))));
}

function scores(g) {
  return h('div', { class: 'cb-scores' },
    h('h1', { class: 'cb-title display small grad' }, 'Scoreboard'),
    boardRows(g.board, true));
}

// Old standings first. Then the round's points roll in, and everyone springs to
// their new place.
async function scoresScript(stage, g, sfx, live) {
  sfx.reveal();
  later(900, () => say(pick(LINES.scores)));
  const board = stage.querySelector('.cb-board');
  const rowOf = new Map([...board.children].map((el) => [el.dataset.id, el]));
  const max = Math.max(1, ...g.board.map((r) => r.score));
  await sleep(1300);
  if (!live()) return;

  const top = g.board.reduce((a, r) => (r.delta > (a ? a.delta : 0) ? r : a), null);
  for (const r of g.board) {
    const el = rowOf.get(r.id);
    if (!el || !r.delta) continue;
    el.classList.add('gain');
    el.querySelector('.cb-row-bar span').style.width = barWidth(r.score, max);
    countUp(el.querySelector('.cb-row-score'), r.score - r.delta, r.score, {
      dur: 900, fmt, onTick: r === top ? (p) => sfx.count(p) : null,
    });
  }
  await sleep(1300);
  if (!live()) return;

  const els = [...board.children];
  const leader = els[0];
  flip(els, () => {
    for (const r of g.board) {
      const el = rowOf.get(r.id);
      if (!el) continue;
      board.append(el);
      el.querySelector('.cb-rank').textContent = r.rank;
    }
  });
  if (els.some((el, i) => board.children[i] !== el)) sfx.swap();
  await sleep(480);
  if (!live()) return;

  // Whoever is on top now gets the spotlight. A new leader gets more of it.
  const first = board.firstElementChild;
  const fresh = first !== leader;
  const [x, y] = at(first.querySelector('.avatar'));
  burst(x, y, { n: fresh ? 26 : 12, speed: fresh ? 26 : 16, colors: [INK.yellow, INK.red, INK.paper] });
  if (fresh) {
    ring(x, y, { color: INK.yellow, radius: 9 });
    sfx.pop();
  }
  kick(first, { s: fresh ? 2.2 : 1.2 });
}

function finalVote(g) {
  const f = g.final;
  return h('div', { class: 'cb-final' },
    promptEl(f.prompt),
    h('div', { class: `cb-grid n${f.answers.length}` }, f.answers.map((text, i) =>
      h('div', { class: 'cb-tile', style: `--i:${i}` },
        h('span', { class: 'cb-tile-n display' }, i + 1),
        h('span', { class: 'cb-tile-text' }, text)))),
    h('div', { class: 'cb-foot' }, timerEl(g)));
}

const FINAL_TB = 2.6;

function bannerEl(tb, sub) {
  return h('div', { class: 'cb-banner', style: `--tb:${tb.toFixed(2)}s`, 'aria-hidden': 'true' },
    h('div', { class: 'cb-band' },
      h('div', { class: 'cb-band-word display grad' }, 'Clapback!'),
      h('div', { class: 'cb-band-sub display' }, sub)));
}

function finalReveal(g) {
  const f = g.final;
  if (!f.rows.length) {
    return { el: h('div', { class: 'cb-final' }, promptEl(f.prompt), h('div', { class: 'cb-verdict display' }, 'Nobody answered')) };
  }
  const sweep = f.rows.find((r) => r.tag === 'CLAPBACK');
  const el = h('div', { class: `cb-final is-reveal ${sweep ? 'knock' : ''}`, style: `--tb:${FINAL_TB}s` },
    promptEl(f.prompt),
    h('div', { class: `cb-grid n${f.rows.length}` }, f.rows.map((r, i) =>
      h('div', { class: `cb-tile ${r.top ? 'win' : ''} ${r.tag ? 'stamped' : ''}`, style: `--i:${i}` },
        h('span', { class: 'cb-tile-text' }, r.text),
        h('span', { class: 'cb-tile-meta' },
          chip(r.author),
          h('span', { class: 'cb-tile-points display' }, `+${fmt(r.points)}`)),
        r.tag && h('span', { class: 'cb-stamp display' }, 'Clapback!')))));
  return { el, banner: sweep && bannerEl(FINAL_TB, `${sweep.author.name} got every vote`) };
}

function over(g, api) {
  const winners = g.board.filter((r) => r.rank === 1);
  const names = winners.map((w) => w.name).join(' & ');
  const headline = winners.length === 1 ? `${names} wins` : winners.length === 2 ? `${names} win` : `${winners.length}-way tie`;
  return h('div', { class: 'cb-over' },
    h('div', { class: 'cb-champs' }, winners.map((w) => avatar(w, 'cb-champ'))),
    h('h1', { class: `cb-winner display grad ${winners.length === 2 ? 'duo' : ''}` }, headline),
    boardRows(g.board),
    h('div', { class: 'cb-over-btns' },
      h('button', { class: 'btn', onclick: () => api.send({ t: 'again' }) }, 'Play again'),
      h('button', { class: 'btn btn-ghost', onclick: () => api.send({ t: 'lobby' }) }, 'Back to lobby')));
}

// The room went back to the lobby. Stop talking.
export function leave() {
  cancel();
}
