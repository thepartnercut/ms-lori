// Walkthrough of the follow-up questions with the mock backend. Run: node test/mockgas.js . 8793 & node test/followups.js
const { chromium } = require('playwright');
const B = 'http://localhost:8793/', API = encodeURIComponent(B + 'exec');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const pad = n => String(n).padStart(2, '0'); const d = new Date(); const TODAY = `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const assert = (c, m) => { if (!c) { console.log('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
(async () => {
  require('fs').mkdirSync('/tmp/shots', { recursive: true });
  // her real situation: q001 skipped yesterday, q002-q006 answered today
  const post = b => fetch(B + 'exec', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(b) });
  await post({ action: 'skip', qid: 'q001', day: '2026-12-17', cid: 's0' });
  for (const [i, q] of ['q002', 'q003', 'q004', 'q005', 'q006'].entries())
    await post({ action: 'upload', qid: q, day: TODAY, topic: 't', take: 1, seconds: 30, cid: 'c' + i, mime: 'audio/mp4', ext: 'm4a', data: Buffer.alloc(900, 1).toString('base64'), recordedAt: `${TODAY}T15:0${i}:00Z` });
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, permissions: ['microphone'] });
  const p = await ctx.newPage();
  const errs = [], clips = []; p.on('pageerror', e => errs.push(e.message));
  p.on('response', r => { if (/\/audio\/.*\.mp3$/.test(r.url())) clips.push(r.url().split('/audio/')[1] + ':' + r.status()); });
  await p.goto(B + '#s=TESTID&api=' + API); await p.waitForSelector('#start'); await sleep(800);
  assert(/5 answered today/.test(await p.textContent('.count')), 'home shows 5 answered today');
  assert((await p.textContent('#start')).includes('Keep going'), 'home offers Keep going');
  await p.click('#start'); await p.waitForSelector('#rec');
  // the voice permission request (v001) jumps the queue
  assert((await p.textContent('.count')).includes('One quick favour'), 'first item is the voice permission request');
  assert((await p.textContent('#qtext')).includes('I give my family permission'), 'permission words are on screen');
  await sleep(600); assert(clips.some(c => c === 'v001.mp3:200'), 'voice clip for the permission request loads');
  await p.screenshot({ path: '/tmp/shots/f0-permission.png' });
  await p.click('#rec'); await p.waitForSelector('#stop'); await sleep(2300); await p.click('#stop'); await p.waitForSelector('#redo');
  assert(!/about this one/.test(await p.textContent('.card')), 'after the permission, no "more about this one" message');
  assert(!(await p.$('#moveon')), 'no Move on link after the permission');
  assert(/5 answered today/.test(await p.textContent('.count')), 'the permission does not count toward the daily 5');
  await p.click('#next'); await p.waitForSelector('#rec');
  assert((await p.textContent('.count')).includes('A little more about this (1 of 4)'), 'next item is a follow-up');
  assert((await p.textContent('#qtext')).startsWith('Tell me about your mystery bag'), 'it is q002 follow-up 1');
  await sleep(600); assert(clips.some(c => c === 'q002-f1.mp3:200'), 'her voice clip for the follow-up loads');
  await p.screenshot({ path: '/tmp/shots/f1-followup.png' });
  // answer it
  await p.click('#rec'); await p.waitForSelector('#stop'); await sleep(2300); await p.click('#stop'); await p.waitForSelector('#redo');
  const saved = await p.textContent('.card');
  assert(/another question about this one/.test(saved), 'saved screen says there is more about this one');
  assert((await p.textContent('#next')).includes('Keep going'), 'button says Keep going');
  assert(!!(await p.$('#moveon')), 'Move on link is offered');
  assert(/5 answered today/.test(await p.textContent('.count')), 'follow-ups do not change the daily count');
  await p.screenshot({ path: '/tmp/shots/f2-saved.png' });
  await p.click('#next'); await p.waitForSelector('#rec');
  assert((await p.textContent('.count')).includes('(2 of 4)'), 'next is follow-up 2 of 4');
  // skip just this one
  await p.click('#skip'); await p.waitForSelector('#rec');
  assert((await p.textContent('.count')).includes('(3 of 4)'), 'skip one goes to follow-up 3');
  await p.click('#rec'); await p.waitForSelector('#stop'); await sleep(2300); await p.click('#stop'); await p.waitForSelector('#moveon');
  await p.click('#moveon'); await p.waitForSelector('#rec');
  const t = await p.textContent('#qtext');
  assert(t.startsWith('Walk me through the first lesson with Unifix'), 'Move on skips the rest of q002 and goes to q003 follow-ups');
  // wait for uploads, check the server log
  await sleep(4000);
  const st = await (await fetch(B + '__state')).json();
  const rows = st.log.slice(1).map(r => `${r[3]}:${r[2]}`);
  assert(rows.includes('recorded:v001'), 'server got the permission recording');
  assert(st.files.some(f => /_v001_permission-to-use-your-voice_t1\.m4a$/.test(f)), 'permission file named like ' + st.files.find(f => f.includes('v001')));
  assert(rows.includes('recorded:q002-f1') && rows.includes('skipped:q002-f2') && rows.includes('recorded:q002-f3') && rows.includes('skipped:q002-f4'), 'server got: ' + rows.slice(6).join(' '));
  assert(st.files.some(f => /_q002-f1_first-letters_t1\.m4a$/.test(f)), 'file named like ' + st.files.find(f => f.includes('q002-f1')));
  // reload: q002 follow-ups never come back, q003 follow-up 1 is next
  await p.goto(B + '?r#s=TESTID&api=' + API); await p.waitForSelector('#start'); await sleep(500); await p.click('#start'); await p.waitForSelector('#rec');
  assert((await p.textContent('#qtext')).startsWith('Walk me through the first lesson with Unifix'), 'after reload, continues with q003 follow-ups');
  // admin
  await p.goto(B + '?a#s=TESTID&admin&api=' + API); await p.waitForSelector('.stats'); await sleep(500);
  const stats = await p.textContent('.stats');
  assert(/5of 100 questions answered/.test(stats.replace(/\s+/g, '')) || /5\s*of 100 questions answered/.test(stats), 'admin: 5 of 100 main questions');
  assert(/2\s*follow-ups answered/.test(stats), 'admin: 2 follow-ups answered');
  assert((await p.textContent('#app')).includes('follow-up 1 of 4'), 'admin labels follow-up recordings');
  await p.screenshot({ path: '/tmp/shots/f3-admin.png', fullPage: true });
  // a fresh start (preview mode): main question, then its 4 follow-ups, then question 2 of 5
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['microphone'] });
  const p2 = await ctx2.newPage(); p2.on('pageerror', e => errs.push(e.message));
  await p2.goto(B + '#demo'); await p2.waitForSelector('#start'); await p2.click('#start'); await p2.waitForSelector('#rec');
  assert((await p2.textContent('.count')).includes('One quick favour'), 'preview: permission request first');
  await p2.click('#skip'); await p2.waitForSelector('#rec');
  assert((await p2.textContent('.count')).includes('Question 1 of 5'), 'preview starts at Question 1 of 5');
  for (let k = 0; k < 5; k++) {
    await p2.click('#rec'); await p2.waitForSelector('#stop'); await sleep(2200); await p2.click('#stop'); await p2.waitForSelector('#redo');
    await p2.click('#next'); await p2.waitForSelector('#rec');
    const lab = await p2.textContent('.count');
    assert(k < 4 ? lab.includes(`(${k + 1} of 4)`) : lab.includes('Question 2 of 5'), `after answer ${k + 1}: ${lab.trim()}`);
  }
  // the skipped permission request waits at the very end of the list
  assert(await p2.evaluate(() => queue().slice(-1)[0].id) === 'v001', 'preview: skipped permission request goes to the end');
  assert(!errs.length, 'no page errors ' + errs.join(' | '));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
