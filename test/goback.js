// Go-back questions, the daily spoken tip, the hints while recording, and the reworked questions' clips.
// Run: node test/mockgas.js . 8793 & node test/goback.js
const { chromium } = require('playwright');
const fs = require('fs');
const B = `http://localhost:${process.env.PORT || 8793}/`, API = encodeURIComponent(B + 'exec');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const pad = n => String(n).padStart(2, '0'); const d = new Date(); const TODAY = `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const assert = (c, m) => { if (!c) { console.log('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
const arr = name => { const s = html.slice(html.indexOf(`const ${name} = [`)); return s.slice(0, s.indexOf('\n];')).split('\n').filter(l => l.trim().startsWith('{"id"')).map(l => JSON.parse(l.trim().replace(/,$/, ''))); };
const Q = arr('QUESTIONS'), G = arr('GO_BACK');
const F = JSON.parse(html.slice(html.indexOf('const FOLLOWUPS = ') + 18).split('\n};')[0] + '}');
(async () => {
  fs.mkdirSync('/tmp/shots', { recursive: true });
  // every question, follow-up and go-back question has a real clip
  const ids = Q.map(q => q.id).concat(Object.entries(F).flatMap(([q, t]) => t.map((_, i) => `${q}-f${i + 1}`)), G.map(q => q.id), ['tip', 'done', 'consent01']);
  const bad = ids.filter(i => { try { return fs.statSync(`${__dirname}/../audio/${i}.mp3`).size < 5000; } catch { return true; } });
  assert(!bad.length, `all ${ids.length} clips exist` + (bad.length ? ' MISSING ' + bad.join(' ') : ''));
  assert(new Set(G.map(q => q.id)).size === G.length && G.every(q => Q.some(x => x.id === q.about)), `${G.length} go-back questions, unique ids, each about a real question`);
  // her situation: these are fully answered (yesterday)
  const post = b => fetch(B + 'exec', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(b) });
  let n = 0;
  for (const q of ['consent01', 'q002', 'q003', 'q004', 'q005', 'q006', 'q116', 'q100', 'q118', 'q119', 'q010', 'q101', 'q102', 'q016', 'q018', 'q047', 'q030', 'q060', 'q027'])
    for (const id of [q, ...(F[q] || []).map((_, i) => `${q}-f${i + 1}`)])
      await post({ action: 'upload', qid: id, day: '2026-12-27', topic: 't', take: 1, seconds: 30, cid: 'c' + n++, mime: 'audio/mp4', ext: 'm4a', data: Buffer.alloc(900, 1).toString('base64'), recordedAt: '2026-12-27T15:00:00Z' });
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const p = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, permissions: ['microphone'] })).newPage();
  const errs = [], clips = []; p.on('pageerror', e => errs.push(e.message));
  p.on('request', r => { const m = r.url().match(/\/audio\/(.*)\.mp3$/); if (m) clips.push(m[1]); });
  await p.goto(B + '#s=TESTID&api=' + API); await p.waitForSelector('#start'); await sleep(800);
  await p.click('#start'); await p.waitForSelector('#rec');
  assert((await p.textContent('.count')).trim() === `Question 1 of 5. Back to “${G[0].topic}”`, 'starts with a go-back question: ' + (await p.textContent('.count')).trim());
  assert((await p.textContent('#qtext')).trim() === G[0].text, 'first go-back text');
  assert((await p.textContent('.tip')).startsWith("Pretend I'm the child."), 'tip is on the question screen');
  await sleep(1000); assert(clips.includes('tip') && !clips.includes(G[0].id), 'the app says the tip first');
  await p.screenshot({ path: '/tmp/shots/g1-question.png' });
  await sleep(9000); assert(clips.includes(G[0].id), 'then reads the question by itself');
  const answer = async ms => { await p.click('#rec'); await p.waitForSelector('#stop'); await sleep(ms); await p.click('#stop'); await p.waitForSelector('#redo'); };
  await p.click('#rec'); await p.waitForSelector('#stop');
  const h1 = await p.textContent('#hint'); await sleep(13000); const h2 = await p.textContent('#hint');
  assert(h1.startsWith("Say it just like") && h2.startsWith('What does the child say'), `hints change while she talks: "${h1}" then "${h2}"`);
  await p.screenshot({ path: '/tmp/shots/g2-recording.png' });
  await p.click('#stop'); await p.waitForSelector('#redo');
  assert(/1 of 5/.test(await p.textContent('.count')), 'go-back answers count toward the 5');
  clips.length = 0;
  await p.click('#next'); await p.waitForSelector('#rec'); await sleep(600);
  assert(!clips.includes('tip') && clips.includes(G[1].id), 'tip is only spoken once a day');
  await p.click('#skip'); await p.waitForSelector('#rec');
  assert((await p.textContent('#qtext')).trim() === G[2].text, 'a skipped go-back moves to the next one');
  for (let i = 0; i < 3; i++) { await answer(2200); await p.click('#next'); await p.waitForSelector('#rec'); }
  const firstNew = Q.find(q => q.id === 'q120');
  assert((await p.textContent('#qtext')).trim() === firstNew.text && (await p.textContent('.count')).includes('Question 5 of 5'), 'after 4 go-backs, new topics: ' + (await p.textContent('#qtext')).slice(0, 50));
  await answer(2200);
  await p.click('#next'); await p.waitForSelector('#rec');
  assert((await p.textContent('#qtext')).trim() === F.q120[0], 'then its smaller pieces');
  await p.screenshot({ path: '/tmp/shots/g3-piece.png' });
  await p.goto(B + '?a#s=TESTID&admin&api=' + API); await p.waitForSelector('.stats'); await sleep(800);
  const st = await p.textContent('.stats');
  assert(/4\s*of \d+ go-back/.test(st), 'admin counts go-back answers'); assert(/19\s*of 118/.test(st), 'admin main count leaves go-backs out');
  // adult questions get the other tip
  await p.goto(B + '?r#s=TESTID&api=' + API); await p.waitForSelector('#start');
  assert(!errs.length, 'no page errors ' + errs.join(' | '));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
