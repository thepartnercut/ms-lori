// Checks the market-ranked question order and that every new voice clip loads. Run: node test/mockgas.js . 8793 & node test/order.js
const { chromium } = require('playwright');
const fs = require('fs');
const B = `http://localhost:${process.env.PORT || 8793}/`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const assert = (c, m) => { if (!c) { console.log('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
const Q = html.slice(html.indexOf('const QUESTIONS = ['), html.indexOf('\n];', html.indexOf('const QUESTIONS = ['))).split('\n').filter(l => l.trim().startsWith('{"id"')).map(l => JSON.parse(l.trim().replace(/,$/, '')));
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['microphone'] });
  const p = await ctx.newPage(); const errs = [], clips = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('response', r => { if (/\/audio\/.*\.mp3$/.test(r.url())) clips.push(r.url().split('/audio/')[1] + ':' + r.status()); });
  await p.goto(B + '#demo'); await p.waitForSelector('#start'); await p.click('#start'); await p.waitForSelector('#rec');
  assert((await p.textContent('.count')).includes('One quick thing first'), 'consent screen still first');
  await p.click('#skip'); await p.waitForSelector('#rec');
  const seen = [];
  for (let k = 0; k < 14; k++) {
    await sleep(500); seen.push((await p.textContent('#qtext')).trim());
    await p.click('#skip'); await p.waitForSelector('#rec');
  }
  const want = Q.slice(0, 14).map(q => q.text);
  seen.forEach((t, i) => assert(t === want[i], `question ${i + 1} is ${Q[i].id} (${Q[i].topic})`));
  assert(Q.length === 118 && new Set(Q.map(q => q.id)).size === 118 && !Q.some(q => q.id === 'q117'), '118 unique questions, q117 unused');
  for (const id of ['q116', 'q100', 'q118', 'q119', 'q010', 'q101'].slice(0, 6)) assert(clips.includes(id + '.mp3:200'), `voice clip ${id}.mp3 loads`);
  // every new clip is served
  const ids = ['q101','q102','q103','q104','q105','q106','q107','q108','q109','q110','q111','q112','q113','q114','q115','q116','q118','q119'];
  const fu = ['q101','q102','q103','q104','q105','q106','q107','q108','q109','q110','q114','q115','q118','q027','q029','q030','q031','q038','q039','q041','q047','q060','q087','q093','q098','q100'];
  const all = ids.map(i => i + '.mp3').concat(fu.flatMap(i => [1,2,3,4].map(n => `${i}-f${n}.mp3`)));
  let bad = [];
  for (const f of all) { const r = await fetch(B + 'audio/' + f); if (r.status !== 200 || (await r.arrayBuffer()).byteLength < 5000) bad.push(f); }
  assert(!bad.length, `all ${all.length} new clips served` + (bad.length ? ' MISSING ' + bad.join(' ') : ''));
  assert(!errs.length, 'no page errors ' + errs.join(' | '));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
