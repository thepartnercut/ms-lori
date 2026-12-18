const { chromium } = require('playwright');
const B = 'http://localhost:8787/';
const API = encodeURIComponent(B + 'exec');
const shot = (p, n) => p.screenshot({ path: `/tmp/shots/${n}.png`, fullPage: false });
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  require('fs').mkdirSync('/tmp/shots', { recursive: true });
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome',
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, permissions: ['microphone'] });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await p.goto(B + '#s=TESTID&api=' + API);
  await p.waitForSelector('#start'); await shot(p, '01-home');
  await p.click('#start');
  await p.waitForSelector('#rec');
  if ((await p.textContent('.count')).includes('One quick thing')) { await p.click('#skip'); await p.waitForSelector('#rec'); } // consent: covered in followups.js
  await shot(p, '02-question');
  const q1 = await p.textContent('#qtext');
  // skip the first question
  await p.click('#skip'); await p.waitForSelector('#rec');
  const q2 = await p.textContent('#qtext');
  console.log('skip moved on:', q1 !== q2);
  for (let i = 0; i < 5; i++) {
    await p.click('#rec'); await p.waitForSelector('#stop');
    if (i === 0) { await sleep(2500); await shot(p, '03-recording'); } else await sleep(2300);
    await p.click('#stop'); await p.waitForSelector('#redo');
    if (i === 0) {
      await shot(p, '04-saved');
      // redo it
      await p.click('#redo'); await p.waitForSelector('#rec');
      console.log('redo label:', await p.textContent('.count'));
      await p.click('#rec'); await p.waitForSelector('#stop'); await sleep(2300); await p.click('#stop'); await p.waitForSelector('#redo');
    }
    if (i === 2) { // simulate an outage for the next upload
      await fetch(B + '__fail?n=3');
    }
    // skip the follow-up questions here (test/followups.js covers them)
    if (i < 4) { await p.click((await p.$('#moveon')) ? '#moveon' : '#next'); await p.waitForSelector('#rec'); }
    else if (await p.$('#moveon')) { await p.click('#moveon'); await p.waitForSelector('#start'); }
    else { // 5th answer has no follow-ups (q116): the saved screen itself says all done; open home again
      console.log('all-done screen:', (await p.textContent('.card')).trim().replace(/\s+/g, ' '));
      await sleep(1500); await p.goto(B + '?d#s=TESTID&api=' + API); await p.waitForSelector('#start'); }
  }
  await shot(p, '05-done-for-today');
  console.log('done text:', (await p.textContent('.card')).trim().replace(/\s+/g, ' '), '| button:', (await p.textContent('#start')).trim());
  // wait for retries (30 s) to push everything up
  await sleep(36000);
  let st = await (await fetch(B + '__state')).json();
  console.log('server log rows:', st.log.length, st.log.map(r => r[3] + ':' + r[2] + ':t' + r[4]).join(' '));
  console.log('files:', st.files.join(', '));
  console.log('status line:', await p.textContent('#status'));
  // reload: should resume, skipped q comes back later, count persists
  await p.goto(B + '?r#s=TESTID&api=' + API); await p.waitForSelector('#start');
  console.log('after reload:', (await p.textContent('.count')).trim(), '| button:', (await p.textContent('#start')).trim());
  await p.click('#start'); await p.waitForSelector('#rec');
  const q7 = await p.textContent('#qtext');
  console.log('bonus label:', await p.textContent('.count'), '| skipped q not yet back:', q7 !== q1);
  // admin view
  await p.goto(B + '?a#s=TESTID&admin&api=' + API); await p.waitForSelector('.stats'); await sleep(500);
  await shot(p, '06-admin');
  await p.click('[data-play]'); await p.waitForSelector('audio', { timeout: 10000 });
  console.log('admin play loaded audio:', await p.$eval('audio', a => a.src.startsWith('blob:')));
  await p.screenshot({ path: '/tmp/shots/07-admin-full.png', fullPage: true });
  // setup screen with no link
  const p2 = await ctx.newPage(); await p2.goto(B + '?x'); await p2.evaluate(() => localStorage.clear()); await p2.goto(B + '?y'); await p2.waitForSelector('#u'); await shot(p2, '08-setup');
  console.log('errors:', errs.length ? errs : 'none');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
