import { CLIP, CLIP_CODEC } from '../clip'

// The recorder inside the frame of a game. gameHtml() puts this text into the page, before the engine and with the nonce, so it
// needs no change of the engine and no new address in the policy.
//
// It takes the browser's own requestAnimationFrame, setTimeout and performance.now in its FIRST lines. The engine puts
// its own in their place (games/engine/tape.ts) and writes down everything that goes through them. A recorder on those would
// end up in the tape, and the run could not be played again the same way, which costs the player the prize. For the same
// reason its messages never reach the engine.
//
// A picture on the screen can only be read between the moment the game has drawn it and the end of that frame, later it is
// black. So whenever anybody asks for the next frame, the recorder asks again after him, and is always the last one in it.
//
// It keeps the last seconds as H.264 from the graphics chip, a few megabytes. Only the picture of the game is in there: score,
// names, chat, coins and menus are parts of the page above it. Until our page says that a run began, it does nothing at all.

// Plain text and not a function that is turned into text: what compiles this file may put helpers of its own into a function.

const RECORDER = String.raw`function recorder(CLIP, CODEC) {
  const up = window.parent;
  if (up === window)
    return;
  const raf = window.requestAnimationFrame.bind(window), caf = window.cancelAnimationFrame.bind(window), wait = window.setTimeout.bind(window), now = performance.now.bind(performance);
  const Enc = window.VideoEncoder, Frame = window.VideoFrame;
  const SECOND = 1e6, LOOK = 2000, SLOW = 24;
  let mine = 0, on = false, /** Counts recordings, so that late answers of an old one are not heard. */ nth = 0;
  let enc = null, canvas = null, shape = 0, size = { width: 0, height: 0 };
  let pieces = [], config = null;
  /** Time of the clip in microseconds. It stands still while a menu lies over the game or the window is hidden. */
  let clock = 0, last = 0, grabbed = 0, sent = 0, /** When the pieces that we have began. */ film = 0;
  let can = null, looked = 0, frames = 0, base = 0;
  let spell = { ms: 0, frames: 0, due: 0, lost: 0 }, bad = 0;
  /** The game got slower. For a second nothing is recorded, to see whether that was the recorder or the game itself. */
  let rest = null;
  /** Where the score rose most. seen: the score of the last seconds. */
  let seen = [], readAt = 0, first = null, gain = 0, moment = -1, best = null;
  let until = 0;
  /** One round of the browser is one picture. madeIn: the round in which the recorder asked for its next one. */
  let round = 0, roundAt = -1, madeIn = 0;
  const begun = (t) => { if (t !== roundAt) { roundAt = t; round++; } };
  const next = () => { madeIn = round; mine = raf(frame); };
  const say = (m) => up.postMessage({ t: 'clip', ...m }, '*');
  const shut = () => { on = false; caf(mine); mine = 0; const e = enc; enc = null; if (e && e.state !== 'closed')
    try {
      e.close();
    }
    catch { /* it has closed itself */ } };
  const forget = () => { nth++; shut(); pieces = []; best = null; config = null; };
  /** how: numbers for our own tests, the page does not read them. */
  const no = (why, how) => { forget(); say({ is: 'no', why, ...(how && { how }) }); };
  /** From the last key picture before "from". */
  const cut = (from, to) => {
    let a = 0;
    for (let i = 0; i < pieces.length; i++)
      if (pieces[i].key && (pieces[i].at <= from || !pieces[a].key))
        a = i;
    return pieces.slice(a).filter((p) => p.at <= to);
  };
  const open = () => {
    const w = canvas.width, h = canvas.height, k = Math.min(1, CLIP.width / Math.max(w, h), Math.sqrt((CLIP.width * CLIP.height) / (w * h))), of = nth;
    const even = (v) => Math.max(16, Math.floor((v * k) / 16) * 16);
    shape = w / h;
    size = { width: even(w), height: even(h) };
    pieces = [];
    film = clock;
    config = null;
    moment = -1;
    best = null;
    gain = 0;
    sent = 0;
    enc = new Enc({
      output: (c, meta) => {
        if (of !== nth)
          return;
        const d = meta?.decoderConfig?.description;
        if (d && !config)
          config = ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice().buffer : d.slice(0);
        const data = new ArrayBuffer(c.byteLength);
        c.copyTo(data);
        pieces.push({ key: c.type === 'key', at: c.timestamp, data });
        // The oldest second goes as soon as the rest is long enough without it.
        const next = pieces.findIndex((p, i) => i > 0 && p.key);
        if (next > 0 && c.timestamp - pieces[next].at > CLIP.seconds * SECOND)
          pieces.splice(0, next);
      },
      error: () => { if (of === nth)
        no('broken'); },
    });
    enc.configure({ codec: CODEC, ...size, bitrate: CLIP.bitrate, framerate: CLIP.fps, hardwareAcceleration: 'prefer-hardware', latencyMode: 'realtime', avc: { format: 'avc' } });
  };
  const readScore = () => {
    const el = document.querySelector('.cg-pts:not([hidden]) .num'), v = el ? Number((el.textContent ?? '').replace(/\D/g, '')) : NaN;
    if (!Number.isFinite(v))
      return;
    first ??= v;
    seen.push({ at: clock, v });
    while (seen.length > 1 && clock - seen[0].at > 2.5 * SECOND)
      seen.shift();
    const rise = v - seen[0].v;
    if (rise > gain * 1.1 && clock > 2 * SECOND) {
      gain = rise;
      moment = clock;
      best = null;
    }
  };
  /** A moment soon after the beginning gets more of what came after it, so that the clip is not a short one. */
  const bestEnd = () => Math.max(moment + (CLIP.seconds - CLIP.before) * SECOND, film + CLIP.seconds * SECOND);
  const keepBest = () => { best = cut(moment - CLIP.before * SECOND, bestEnd()); };
  const frame = (t) => {
    begun(t);
    mine = 0;
    if (!on)
      return;
    // Whoever draws asks for the next frame before this. When nobody does, there is nothing to record either.
    next();
    const step = t - last;
    last = t;
    if (step <= 0 || step > 250)
      return;
    // A menu lies over the game, or it is paused.
    if (document.querySelector('.cg-screen')?.firstElementChild && !until)
      return;
    // How it runs without the recorder, measured before there is one.
    if (looked < LOOK) {
      looked += step;
      frames++;
      if (looked >= LOOK) {
        base = looked / frames;
        if (base > SLOW)
          no('slow');
      }
      return;
    }
    if (can === null)
      return;
    if (!can)
      return no('chip');
    clock += step * 1000;
    if (rest) {
      rest.ms += step;
      rest.frames++;
      if (until && clock > until)
        return finish();
      if (rest.ms < 1000)
        return;
      const calm = rest.ms / rest.frames, { mean } = rest;
      rest = null;
      if (mean > calm * 1.2 || calm > 45)
        return no('slow', { mean, calm, base });
      // It was the game. The film begins anew, because a second is missing in it. The best moment so far is kept.
      base = calm;
      pieces = [];
      film = clock;
      sent = 0;
      if (!best)
        moment = -1, gain = 0;
    }
    spell.ms += step;
    spell.frames++;
    if (spell.ms >= 1500) {
      const mean = spell.ms / spell.frames, late = spell.lost > spell.due * 0.6, slower = mean > SLOW && mean > base * 1.3, was = spell;
      bad = late || slower ? bad + 1 : 0;
      spell = { ms: 0, frames: 0, due: 0, lost: 0 };
      if (bad >= 4 && late)
        return no('slow', { ...was, base });
      if (bad >= 2 && slower && !until) {
        bad = 0;
        rest = { ms: 0, frames: 0, mean };
        return;
      }
    }
    if (until && clock > until)
      return finish();
    if (t - grabbed < 1000 / CLIP.fps - 4)
      return;
    grabbed = t;
    try {
      if (!canvas?.isConnected) {
        canvas = null;
        for (const c of document.querySelectorAll('canvas'))
          // The one of the engine. Others lie over it, like the glass of a rifle.
          if (c.className === 'cg-canvas') { canvas = c; break }
          else if (!canvas || c.clientWidth * c.clientHeight > canvas.clientWidth * canvas.clientHeight)
            canvas = c;
      }
      if (!canvas || canvas.width < 64 || canvas.height < 64)
        return;
      if (!enc || Math.abs(canvas.width / canvas.height / shape - 1) > 0.02) {
        if (enc)
          try {
            enc.close();
          }
          catch { /* closed */ }
        nth++;
        open();
      }
      spell.due++;
      if (enc.encodeQueueSize > 8) {
        spell.lost++;
        return;
      }
      const f = new Frame(canvas, { timestamp: Math.round(clock), alpha: 'discard' });
      enc.encode(f, { keyFrame: sent++ % CLIP.keyEvery === 0 });
      f.close();
    }
    catch {
      return no('broken');
    }
    if (clock - readAt > 0.2 * SECOND && !until) {
      readAt = clock;
      readScore();
    }
    if (moment >= 0 && !best && clock > bestEnd() + 0.2 * SECOND)
      keepBest();
  };
  const finish = () => {
    const e = enc, of = nth;
    on = false;
    caf(mine);
    mine = 0;
    if (!e)
      return no('short');
    e.flush().then(() => {
      if (of !== nth)
        return;
      if (moment >= 0 && !best)
        keepBest();
      // A score that rises all the time has no best moment. Then the end of the run is the clip.
      const whole = Math.max(1, clock / SECOND), usual = seen.length && first !== null ? ((seen.at(-1).v - first) / whole) * 2.5 : 0;
      if (gain < usual * 1.6)
        best = null;
      try {
        e.close();
      }
      catch { /* closed */ }
      enc = null;
      if (!config || pieces.length < CLIP.fps * 3)
        return no('short');
      say({ is: 'can' });
    }, () => { if (of === nth)
      no('broken'); });
  };
  // First come, first served: the engine never hears of these.
  window.addEventListener('message', (e) => {
    const m = e.data;
    if (e.source !== up || m?.t !== 'clip')
      return;
    e.stopImmediatePropagation();
    if (m.do === 'off')
      forget();
    if (m.do === 'start') {
      forget();
      if (!Enc || !Frame)
        return say({ is: 'no', why: 'browser' });
      const of = nth;
      clock = grabbed = readAt = gain = looked = frames = until = bad = 0;
      rest = null;
      moment = -1;
      first = null;
      seen = [];
      canvas = null;
      spell = { ms: 0, frames: 0, due: 0, lost: 0 };
      if (can === null)
        Enc.isConfigSupported({ codec: CODEC, width: CLIP.width, height: CLIP.height, bitrate: CLIP.bitrate, framerate: CLIP.fps, hardwareAcceleration: 'prefer-hardware', latencyMode: 'realtime', avc: { format: 'avc' } }).then((r) => { can = r.supported === true; }, () => { can = false; });
      on = true;
      last = now();
      // Not at once: the game has asked for its next frame already, and this one comes after it.
      wait(() => { if (of === nth && on && !mine)
        next(); }, 0);
    }
    if (m.do === 'end' && on && !until) {
      if (!enc)
        return no('short');
      until = clock + SECOND;
      // Without frames, in a hidden window, it has to end as well.
      const of = nth;
      wait(() => { if (of === nth && on)
        finish(); }, 1600);
    }
    if (m.do === 'give' && !on && config)
      say({ is: 'pieces', ask: m.ask, config, pieces: m.which === 'best' && best && best.length >= CLIP.fps * 3 ? best : cut(clock - CLIP.seconds * SECOND, Infinity) });
  }, true);
  // In the round that goes on now the recorder keeps its place, it is behind everybody already. In the next one it goes to the end.
  window.requestAnimationFrame = (fn) => {
    const id = raf((t) => { begun(t); fn(t); });
    if (mine && madeIn === round) { caf(mine); next(); }
    return id;
  };
}`

export const CLIP_SCRIPT = `(${RECORDER})(${JSON.stringify(CLIP)}, ${JSON.stringify(CLIP_CODEC)})`
