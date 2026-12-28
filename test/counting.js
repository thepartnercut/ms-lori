// The counting-set questions (q003-f5 to f10) and the extra recording time after Done.
// Run: node test/mockgas.js . 8793 & node test/counting.js
const { chromium } = require('playwright');
const B = `http://localhost:${process.env.PORT || 8793}/`, API = encodeURIComponent(B + 'exec');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const assert = (c, m) => { if (!c) { console.log('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
(async () => {
  // her real situation on 2026-12-28: these main questions and all their follow-ups are answered
  const post = b => fetch(B + 'exec', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(b) });
  let n = 0;
  for (const q of ['consent01', 'q002', 'q003', 'q004', 'q005', 'q006', 'q116', 'q100', 'q118', 'q119', 'q010'])
    for (const id of ['consent01', 'q116', 'q119'].includes(q) ? [q] : [q, 1, 2, 3, 4].map(x => x === q ? q : `${q}-f${x}`))
      await post({ action: 'upload', qid: id, day: '2026-12-27', topic: 't', take: 1, seconds: 30, cid: 'c' + n, mime: 'audio/mp4', ext: 'm4a', data: Buffer.alloc(900, 1).toString('base64'), recordedAt: `2026-12-27T15:${String(n++).padStart(2, '0')}:00Z` });
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const p = await (await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['microphone'] })).newPage();
  const errs = [], clips = []; p.on('pageerror', e => errs.push(e.message));
  p.on('response', r => { if (/\/audio\/.*\.mp3$/.test(r.url())) clips.push(r.url().split('/audio/')[1] + ':' + r.status()); });
  await p.goto(B + '#s=TESTID&api=' + API); await p.waitForSelector('#start'); await sleep(800);
  await p.click('#start'); await p.waitForSelector('#rec');
  const starts = ['Your answer about counting mistakes was cut off', 'Pretend I am four', 'When you teach this counting lesson', 'How do you make this counting lesson easier', 'Another teacher asks', 'Have you looked through the pages'];
  for (let i = 0; i < 6; i++) {
    const lab = await p.textContent('.count'), t = (await p.textContent('#qtext')).trim();
    assert(t.startsWith(starts[i]) && lab.includes(`(${i + 5} of 10)`), `${i + 1}: ${lab.trim()} ${t.slice(0, 45)}`);
    await sleep(i ? 500 : 10000); assert(clips.includes(`q003-f${i + 5}.mp3:200`), `voice clip q003-f${i + 5} loads`);
    await p.click('#rec'); await p.waitForSelector('#stop'); await sleep(2100);
    const tapped = Date.now(); await p.click('#stop'); 
    if (i === 0) { await sleep(300); assert((await p.textContent('#stop')).includes('Saving'), 'button says Saving'); await p.screenshot({ path: '/tmp/saving.png' }); }
    await p.waitForSelector('#redo');
    if (i === 0) {
      assert(Date.now() - tapped >= 2400, 'keeps recording after Done: ' + (Date.now() - tapped) + ' ms');
      await p.click('#listen');
      const secs = await p.evaluate(async () => { const c = new AudioContext(); return (await c.decodeAudioData(await (await fetch(document.querySelector('#player').src)).arrayBuffer())).duration; });
      assert(secs > 4.2, 'saved audio is longer than the 2.1 s before the tap: ' + secs.toFixed(1) + ' s');
    }
    await p.click('#next'); await p.waitForSelector('#rec');
  }
  assert((await p.textContent('.count')).includes('Question 1 of 5'), 'then a new question comes next: ' + (await p.textContent('#qtext')).slice(0, 40));
  await sleep(3000);
  const st = await (await fetch(B + '__state')).json();
  assert(st.files.some(f => /_q003-f10_counting-objects_t1/.test(f)), 'approval answer is filed as ' + st.files.find(f => f.includes('q003-f10')));
  assert(!errs.length, 'no page errors ' + errs.join(' | '));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
