// Звук: щелчки колеса, сигналы отсчёта и музыка прокрута (генерируется на лету).
// Всё на Web Audio и генерируется на лету; из файла — только музыка заставки финала. Браузер разрешает звук только после первого клика по странице.
(() => {
  let ctx = null, master = null, noise = null;
  function ac() {
    if (!ctx) {
      ctx = new AudioContext();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18; comp.ratio.value = 4;
      master = ctx.createGain();
      master.gain.value = 0.9;
      master.connect(comp).connect(ctx.destination);
      noise = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  addEventListener('pointerdown', () => ac(), { once: true });

  const env = (g, t, peak, attack, decay) => {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  };
  function noiseHit(t, { freq, q = 3, peak, decay, type = 'bandpass', dest = master }) {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.playbackRate.value = 0.9 + Math.random() * 0.2;
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    env(g, t, peak, 0.002, decay);
    src.connect(f).connect(g).connect(dest);
    src.start(t, Math.random() * 0.4); src.stop(t + decay + 0.05);
  }
  function tone(t, { freq, type = 'triangle', peak, attack = 0.005, decay, dest = master, glide }) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (glide) o.frequency.exponentialRampToValueAtTime(glide, t + attack + decay);
    const g = ctx.createGain();
    env(g, t, peak, attack, decay);
    o.connect(g).connect(dest);
    o.start(t); o.stop(t + attack + decay + 0.05);
  }
  const hz = n => 440 * Math.pow(2, (n - 69) / 12); // номер MIDI-ноты → частота

  // ---- щелчок колеса: мягкий «деревянный» стук ----
  let lastTick = 0;
  function tick() {
    if (!ctx) return;
    const t = ctx.currentTime;
    if (t - lastTick < 0.03) return;
    lastTick = t;
    noiseHit(t, { freq: 2100 + Math.random() * 500, q: 5, peak: 0.22, decay: 0.035 });
    tone(t, { freq: 340 + Math.random() * 40, type: 'sine', peak: 0.12, attack: 0.002, decay: 0.05, glide: 220 });
  }

  // ---- отсчёт: короткий мягкий сигнал, на старте выше ----
  function beep(go) {
    ac();
    const t = ctx.currentTime;
    tone(t, { freq: go ? hz(84) : hz(76), type: 'sine', peak: 0.16, decay: go ? 0.45 : 0.18 });
    tone(t, { freq: go ? hz(96) : hz(88), type: 'sine', peak: 0.04, decay: go ? 0.3 : 0.12 });
  }

  // ---- музыка прокрута: арпеджио + бас + хэт, темп от скорости колеса ----
  const CHORDS = [[57, 60, 64, 69], [53, 57, 60, 65], [48, 52, 55, 60], [55, 59, 62, 67]]; // Am F C G
  const ARP = [0, 1, 2, 3, 2, 1, 2, 3];
  let spin = null;
  function spinStart(getSpeed) {
    ac();
    // серия на выбывании: музыка не обрывается между прокрутами, между ними темп просто опускается
    if (spin) { spin.getSpeed = getSpeed; return; }
    const bus = ctx.createGain();
    bus.gain.value = 0.0001;
    bus.gain.exponentialRampToValueAtTime(0.55, ctx.currentTime + 0.4);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 3200;
    bus.connect(lp).connect(master);
    spin = { bus, lp, getSpeed, step: 0, next: ctx.currentTime + 0.05, timer: null };
    spin.timer = setInterval(schedule, 25);
  }
  function schedule() {
    if (!spin) return;
    const speed = Math.max(0, spin.getSpeed()); // оборотов в секунду
    const bpm = Math.min(190, 78 + speed * 45);
    const sixteenth = 60 / bpm / 4;
    spin.lp.frequency.setTargetAtTime(900 + Math.min(1, speed / 2) * 3000, ctx.currentTime, 0.2);
    while (spin.next < ctx.currentTime + 0.12) {
      const s = spin.step, t = spin.next;
      const chord = CHORDS[Math.floor(s / 16) % CHORDS.length];
      tone(t, { freq: hz(chord[ARP[s % 8]] + 12), type: 'triangle', peak: 0.09, decay: sixteenth * 1.6, dest: spin.bus });
      if (s % 4 === 0) tone(t, { freq: hz(chord[0] - 12), type: 'sine', peak: 0.2, attack: 0.01, decay: sixteenth * 3, dest: spin.bus });
      if (s % 4 === 2) noiseHit(t, { freq: 8000, type: 'highpass', q: 0.7, peak: 0.05, decay: 0.04, dest: spin.bus });
      if (s % 16 === 8) noiseHit(t, { freq: 1800, q: 1, peak: 0.08, decay: 0.12, dest: spin.bus });
      spin.step++;
      spin.next += sixteenth;
    }
  }
  function spinStop(now) {
    if (!spin) return;
    const s = spin;
    spin = null;
    clearInterval(s.timer);
    const t = ctx.currentTime;
    s.bus.gain.cancelScheduledValues(t);
    s.bus.gain.setValueAtTime(Math.max(0.0001, s.bus.gain.value), t);
    s.bus.gain.exponentialRampToValueAtTime(0.0001, t + (now ? 0.05 : 0.6));
  }

  // ---- победа и вылет ----
  function win() {
    ac();
    const t = ctx.currentTime + 0.05;
    [60, 64, 67, 72].forEach((n, i) => tone(t + i * 0.09, { freq: hz(n + 12), type: 'triangle', peak: 0.16, decay: 0.5 }));
    [60, 64, 67, 72, 76].forEach(n => tone(t + 0.4, { freq: hz(n + 12), type: 'triangle', peak: 0.07, attack: 0.02, decay: 1.6 }));
    tone(t + 0.4, { freq: hz(48), type: 'sine', peak: 0.2, attack: 0.02, decay: 1.4 });
    noiseHit(t + 0.4, { freq: 6000, type: 'highpass', q: 0.5, peak: 0.06, decay: 0.8 });
  }
  // ---- монеты (coins.js) ----
  // монетка долетела до кошелька: короткий звон, каждая следующая на полтона выше (i), чтобы россыпь звучала лесенкой
  function coin(i = 0) {
    if (!ctx) return;
    const t = ctx.currentTime;
    tone(t, { freq: hz(88 + Math.min(i, 10)), type: 'sine', peak: 0.07, attack: 0.002, decay: 0.14 });
    tone(t + 0.035, { freq: hz(95 + Math.min(i, 10)), type: 'sine', peak: 0.04, attack: 0.002, decay: 0.18 });
  }
  // оплата: мягкий двойной звон вверх по кварте с тёплым низом — в духе подтверждения оплаты с телефона, свой, не чужой файл
  function pay() {
    ac();
    const t = ctx.currentTime + 0.02;
    tone(t, { freq: hz(83), type: 'sine', peak: 0.16, attack: 0.004, decay: 0.32 });
    tone(t + 0.09, { freq: hz(88), type: 'sine', peak: 0.18, attack: 0.004, decay: 0.6 });
    tone(t + 0.09, { freq: hz(100), type: 'sine', peak: 0.03, attack: 0.01, decay: 0.4 });
    tone(t, { freq: hz(64), type: 'triangle', peak: 0.05, attack: 0.01, decay: 0.5 });
  }
  // шлепок: низкий удар и мокрый шум; роза — мягкий шелест
  function splat(kind) {
    ac();
    const t = ctx.currentTime;
    if (kind === 'rose') {
      noiseHit(t, { freq: 5000, type: 'highpass', q: 0.6, peak: 0.08, decay: 0.25 });
      tone(t, { freq: hz(88), type: 'sine', peak: 0.05, decay: 0.3 });
      return;
    }
    tone(t, { freq: kind === 'egg' ? 260 : 180, type: 'sine', peak: 0.22, attack: 0.003, decay: 0.12, glide: 70 });
    noiseHit(t, { freq: kind === 'pie' ? 900 : 1400, q: 0.8, peak: 0.25, decay: 0.16 });
    noiseHit(t + 0.03, { freq: 600, type: 'lowpass', q: 0.5, peak: 0.12, decay: 0.22 });
    if (kind === 'egg') tone(t + 0.01, { freq: 2600, type: 'triangle', peak: 0.05, decay: 0.04 });
  }
  // «КАР!» дважды: пила через полосовой фильтр с падающим тоном и немного шума
  function caw() {
    ac();
    const t = ctx.currentTime;
    for (const [d, f0] of [[0, 640], [0.34, 580]]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f0, t + d);
      o.frequency.exponentialRampToValueAtTime(f0 * 0.6, t + d + 0.24);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 1350; bp.Q.value = 2.4;
      const g = ctx.createGain();
      env(g, t + d, 0.24, 0.012, 0.24);
      o.connect(bp).connect(g).connect(master);
      o.start(t + d); o.stop(t + d + 0.3);
      noiseHit(t + d, { freq: 1900, q: 1.3, peak: 0.08, decay: 0.2 });
    }
  }
  function out() {
    ac();
    const t = ctx.currentTime;
    tone(t, { freq: hz(67), type: 'triangle', peak: 0.1, decay: 0.18, glide: hz(64) });
    tone(t + 0.16, { freq: hz(62), type: 'triangle', peak: 0.1, decay: 0.4, glide: hz(55) });
  }
  // обманки выбывания (scene.js playTrick, comeBack): фильм вернулся — те же ноты, что у вылета, но вверх; свет щёлкнул; удар в темноте; гул из-под стола
  function saved() {
    ac();
    const t = ctx.currentTime;
    tone(t, { freq: hz(62), type: 'triangle', peak: 0.1, decay: 0.18, glide: hz(67) });
    tone(t + 0.14, { freq: hz(74), type: 'triangle', peak: 0.1, decay: 0.45 });
  }
  function lamp() {
    ac();
    const t = ctx.currentTime;
    tone(t, { freq: 1500, type: 'triangle', peak: 0.07, attack: 0.001, decay: 0.03, glide: 700 });
    tone(t + 0.01, { freq: 120, type: 'sine', peak: 0.12, attack: 0.004, decay: 0.25, glide: 70 });
  }
  function thud() {
    ac();
    const t = ctx.currentTime;
    tone(t, { freq: 105, type: 'sine', peak: 0.5, attack: 0.004, decay: 0.55, glide: 36 });
    tone(t, { freq: 210, type: 'triangle', peak: 0.1, attack: 0.002, decay: 0.12, glide: 80 });
  }
  function rise() {
    ac();
    const t = ctx.currentTime;
    tone(t, { freq: 42, type: 'sine', peak: 0.3, attack: 1.1, decay: 0.5, glide: 98 });
    tone(t, { freq: 63, type: 'triangle', peak: 0.06, attack: 1.1, decay: 0.5, glide: 147 });
  }
  // ---- вылеты и события выбывания (modes/fx.js, scene.js): у каждого материала свой звук. pace — во сколько раз быстрее обычного идёт сама сцена ----
  // долгий шум: частота едет от from к to, громкость нарастает attack секунд и спадает decay
  function wash(t, { from, to = from, q = 0.8, peak, attack, decay, type = 'bandpass', dest = master }) {
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), end = t + attack + decay;
    src.buffer = noise; src.loop = true; f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, end);
    env(g, t, peak, attack, decay); src.connect(f).connect(g).connect(dest); src.start(t, Math.random() * 0.4); src.stop(end + 0.05);
  }
  const some = (n, f) => { for (let i = 0; i < n; i++) f(i, Math.random()); };
  // огонь: вспыхнуло, гудит, трещит
  function burn(pace = 1) {
    ac(); const t = ctx.currentTime, L = 1.25 / pace;
    wash(t, { from: 240, to: 700, q: 0.5, peak: 0.55, attack: 0.16, decay: L, type: 'lowpass' });
    wash(t + 0.03, { from: 900, to: 2600, peak: 0.17, attack: 0.3 / pace, decay: L * 0.8 });
    some(26, (i, r) => noiseHit(t + 0.08 + r * L, { freq: 1500 + Math.random() * 4200, q: 6, peak: 0.14 + 0.45 * Math.random() ** 3, decay: 0.012 + 0.02 * Math.random() }));
  }
  // стекло: треск, миг тишины, взрыв и звон осколков
  function glass(pace = 1) {
    ac(); const t = ctx.currentTime, b = t + 0.30 / pace;
    noiseHit(t, { freq: 3800, q: 2, peak: 0.3, decay: 0.03 }); some(7, (i, r) => noiseHit(t + 0.012 + r * 0.14, { freq: 3000 + Math.random() * 3500, q: 7, peak: 0.12, decay: 0.014 }));
    noiseHit(b, { freq: 2600, type: 'highpass', q: 0.5, peak: 0.3, decay: 0.24 }); wash(b, { from: 6500, to: 3200, q: 0.7, peak: 0.10, attack: 0.004, decay: 0.7 / pace, type: 'highpass' });
    tone(b, { freq: 150, type: 'sine', peak: 0.28, attack: 0.002, decay: 0.2, glide: 52 });
    some(16, (i, r) => tone(b + 0.02 + r ** 1.6 * 0.85 / pace, { freq: 2300 + Math.random() * 4600, type: 'sine', peak: 0.012 + 0.034 * (1 - r), attack: 0.001, decay: 0.09 + 0.25 * Math.random() }));
  }
  // пыль: сухой шорох на ветру
  function dust(pace = 1) {
    ac(); const t = ctx.currentTime;
    wash(t, { from: 700, to: 3400, q: 0.9, peak: 0.13, attack: 0.45 / pace, decay: 0.95 / pace }); wash(t + 0.1, { from: 5200, to: 8200, peak: 0.045, attack: 0.5 / pace, decay: 0.8 / pace, type: 'highpass' });
    tone(t, { freq: 196, type: 'sine', peak: 0.05, attack: 0.3, decay: 0.9 / pace, glide: 110 });
  }
  // короткий разряд: k — сила
  function zap(k = 1) {
    ac(); const t = ctx.currentTime;
    some(Math.round(4 + 7 * k), (i, r) => noiseHit(t + r * 0.09, { freq: 2400 + Math.random() * 3600, q: 3, peak: 0.36 * k, decay: 0.012 }));
    tone(t, { freq: 118 + Math.random() * 14, type: 'sawtooth', peak: 0.09 * k, attack: 0.002, decay: 0.08 });
  }
  // разряд: трещит по краю, щелчок — и картинка схлопнулась
  function volt(pace = 1) {
    ac(); const t = ctx.currentTime, b = t + 0.38 / pace;
    for (let i = 0; i < 4; i++) setTimeout(zap, i * 95 / pace, 0.5 + 0.15 * i);
    tone(b, { freq: 2600, type: 'sine', peak: 0.12, attack: 0.002, decay: 0.24, glide: 60 }); tone(b, { freq: 90, type: 'sine', peak: 0.26, attack: 0.002, decay: 0.24, glide: 38 });
    noiseHit(b, { freq: 1800, q: 0.7, peak: 0.24, decay: 0.09 }); tone(b + 0.27 / pace, { freq: 3100, type: 'sine', peak: 0.04, attack: 0.001, decay: 0.3 });
  }
  // оба сразу: удар грома
  function thunder() {
    volt(1); const t = ctx.currentTime + 0.38;
    tone(t, { freq: 78, type: 'sine', peak: 0.5, attack: 0.004, decay: 1.1, glide: 30 }); wash(t, { from: 1400, to: 110, q: 0.4, peak: 0.34, attack: 0.006, decay: 1.2, type: 'lowpass' });
  }
  // лампа втягивает: гул вверх и хлопок света
  function pull(pace = 1) {
    ac(); const t = ctx.currentTime, b = t + 0.66 / pace;
    tone(t, { freq: 82, type: 'triangle', peak: 0.16, attack: 0.55 / pace, decay: 0.12, glide: 620 }); wash(t, { from: 380, to: 5200, q: 1.4, peak: 0.14, attack: 0.56 / pace, decay: 0.12 });
    tone(b, { freq: hz(76), type: 'sine', peak: 0.10, attack: 0.003, decay: 0.7 }); tone(b, { freq: hz(83), type: 'sine', peak: 0.05, attack: 0.003, decay: 0.9 }); tone(b, { freq: 120, type: 'sine', peak: 0.18, attack: 0.002, decay: 0.2, glide: 55 });
  }
  // щелчок пальцев в тишине
  function snap() {
    ac(); const t = ctx.currentTime;
    noiseHit(t, { freq: 1700, q: 1.6, peak: 0.55, decay: 0.045 }); noiseHit(t + 0.004, { freq: 3300, q: 2, peak: 0.3, decay: 0.03 }); tone(t, { freq: 940, type: 'triangle', peak: 0.12, attack: 0.001, decay: 0.05, glide: 420 });
    for (let i = 1; i < 6; i++) noiseHit(t + i * 0.055, { freq: 1500, q: 1.2, peak: 0.13 / i, decay: 0.09 }); tone(t + 0.03, { freq: 62, type: 'sine', peak: 0.34, attack: 0.02, decay: 1.4, glide: 34 });
  }
  // металл о металл: постер заклинило в столе (три рывка, как искры в modes/fx.js)
  function grind() {
    ac(); const t = ctx.currentTime;
    for (const [d, L, k] of [[0, 0.42, 1], [0.42, 0.34, 0.8], [0.93, 0.12, 0.7]]) {
      wash(t + d, { from: 2300, to: 1500, q: 9, peak: 0.24 * k, attack: 0.01, decay: L }); wash(t + d, { from: 4100, to: 3300, q: 12, peak: 0.12 * k, attack: 0.01, decay: L * 0.8 });
      tone(t + d, { freq: 170, type: 'sawtooth', peak: 0.05 * k, attack: 0.004, decay: L * 0.7, glide: 120 }); tone(t + d, { freq: 88, type: 'sine', peak: 0.26 * k, attack: 0.003, decay: 0.16, glide: 46 });
    }
  }
  // плёнку крутят назад sec секунд: клавиша, визг ленты, клавиша
  function rewind(sec) {
    ac(); const t = ctx.currentTime, click = x => { noiseHit(x, { freq: 1100, q: 1.4, peak: 0.3, decay: 0.035 }); tone(x, { freq: 130, type: 'sine', peak: 0.2, attack: 0.002, decay: 0.09, glide: 70 }); };
    click(t); click(t + sec);
    const o = ctx.createOscillator(), w = ctx.createOscillator(), wg = ctx.createGain(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = 'sawtooth'; o.frequency.setValueAtTime(260, t + 0.05); o.frequency.exponentialRampToValueAtTime(1500, t + sec * 0.45); o.frequency.exponentialRampToValueAtTime(420, t + sec);
    w.type = 'square'; w.frequency.value = 17; wg.gain.value = 170; w.connect(wg).connect(o.frequency); bp.type = 'bandpass'; bp.frequency.value = 1700; bp.Q.value = 1.1;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.055, t + 0.12); g.gain.setValueAtTime(0.055, t + sec - 0.25); g.gain.exponentialRampToValueAtTime(0.0001, t + sec);
    o.connect(bp).connect(g).connect(master); o.start(t); w.start(t); o.stop(t + sec + 0.05); w.stop(t + sec + 0.05);
    wash(t + 0.05, { from: 1800, to: 5200, q: 0.8, peak: 0.07, attack: 0.3, decay: Math.max(0.2, sec - 0.35) });
  }
  // пепел слетается обратно: огонь, пущенный назад
  function ashes() {
    ac(); const t = ctx.currentTime;
    wash(t, { from: 2600, to: 420, q: 0.6, peak: 0.16, attack: 1.15, decay: 0.2 }); some(22, (i, r) => noiseHit(t + r ** 0.6 * 1.2, { freq: 1800 + Math.random() * 3800, q: 6, peak: 0.03 + 0.10 * r, decay: 0.016 }));
    [57, 64, 69].forEach((n, i) => tone(t + 0.1 * i, { freq: hz(n), type: 'triangle', peak: 0.045, attack: 1.0, decay: 0.7 }));
  }
  // портрет в луче лампы: проектор загудел, луч замигал, всё стихло (время — как в modes/fx.js, face)
  function beam() {
    ac(); const t = ctx.currentTime;
    tone(t, { freq: 58, type: 'triangle', peak: 0.12, attack: 0.5, decay: 2.3, glide: 52 }); wash(t, { from: 1100, to: 1300, q: 1.2, peak: 0.03, attack: 0.5, decay: 2.2 });
    [[0.15, 69], [0.34, 72], [0.53, 76]].forEach(([d, n]) => tone(t + d, { freq: hz(n), type: 'sine', peak: 0.06, attack: 0.05, decay: 1.6 }));
    some(9, (i, r) => { noiseHit(t + 1.6 + r * 0.8, { freq: 2600, q: 4, peak: 0.13, decay: 0.02 }); }); tone(t + 1.62, { freq: 112, type: 'sawtooth', peak: 0.03, attack: 0.02, decay: 0.75 });
    tone(t + 2.4, { freq: 420, type: 'sine', peak: 0.10, attack: 0.01, decay: 0.85, glide: 46 }); wash(t + 2.4, { from: 3800, to: 500, peak: 0.06, attack: 0.05, decay: 0.8 }); [[2.45, 64], [2.7, 60], [2.95, 57]].forEach(([d, n]) => tone(t + d, { freq: hz(n), type: 'triangle', peak: 0.05, attack: 0.01, decay: 0.6 }));
  }
  // ---- гонка (modes/race.js): k — громкость, чем ближе к камере, тем больше. Постоянного гула нет нарочно: он звучал бы как шум ----
  // стекло о стекло или о борт
  function marble(k = 1) { if (!ctx) return; k *= 2.6; const t = ctx.currentTime, f = 2500 + Math.random() * 1700; tone(t, { freq: f, type: 'sine', peak: 0.075 * k, attack: 0.001, decay: 0.035 }); tone(t, { freq: f * 1.62, type: 'sine', peak: 0.03 * k, attack: 0.001, decay: 0.02 }); noiseHit(t, { freq: 4200, q: 2, peak: 0.07 * k, decay: 0.008 }); }
  // отбойник, батут, перчатка
  function bumper(k = 1) { if (!ctx) return; k *= 2.8; const t = ctx.currentTime; tone(t, { freq: 420, type: 'sine', peak: 0.17 * k, attack: 0.002, decay: 0.13, glide: 150 }); tone(t, { freq: 880, type: 'triangle', peak: 0.04 * k, attack: 0.002, decay: 0.06, glide: 520 }); }
  // пушка: удар и свист улетающего шара
  function cannon(k = 1) { if (!ctx) return; k *= 2.6; const t = ctx.currentTime; tone(t, { freq: 130, type: 'sine', peak: 0.5 * k, attack: 0.003, decay: 0.42, glide: 38 }); noiseHit(t, { freq: 700, q: 0.7, peak: 0.34 * k, decay: 0.12 }); tone(t + 0.05, { freq: 620, type: 'sine', peak: 0.05 * k, attack: 0.05, decay: 0.7, glide: 1500 }); }
  // ведро попкорна разлетелось
  function popcorn(k = 1) { if (!ctx) return; k *= 3.6; const t = ctx.currentTime; tone(t, { freq: 190, type: 'triangle', peak: 0.14 * k, attack: 0.002, decay: 0.09, glide: 90 }); some(7, (i, r) => noiseHit(t + r * 0.2, { freq: 900 + Math.random() * 1700, q: 3, peak: 0.17 * k * (1 - r * 0.6), decay: 0.02 })); }
  // стеклянная стена рухнула
  function pane(k = 1) { if (!ctx) return; k *= 2.4; const t = ctx.currentTime; noiseHit(t, { freq: 2600, type: 'highpass', q: 0.5, peak: 0.32 * k, decay: 0.22 }); tone(t, { freq: 150, type: 'sine', peak: 0.26 * k, attack: 0.002, decay: 0.2, glide: 52 }); some(18, (i, r) => tone(t + 0.02 + r ** 1.6, { freq: 2300 + Math.random() * 4600, type: 'sine', peak: (0.012 + 0.034 * (1 - r)) * k, attack: 0.001, decay: 0.09 + 0.25 * Math.random() })); }
  // портал
  function whoosh(k = 1) { if (!ctx) return; k *= 2.4; const t = ctx.currentTime; wash(t, { from: 500, to: 3400, q: 1.6, peak: 0.11 * k, attack: 0.12, decay: 0.22 }); tone(t, { freq: 330, type: 'sine', peak: 0.06 * k, attack: 0.04, decay: 0.3, glide: 990 }); }
  // сердцебиение, пока финальное колесо доползает: два глухих удара
  function heart() {
    ac();
    const t = ctx.currentTime;
    tone(t, { freq: 62, type: 'sine', peak: 0.3, attack: 0.008, decay: 0.16, glide: 40 });
    tone(t + 0.17, { freq: 54, type: 'sine', peak: 0.2, attack: 0.008, decay: 0.2, glide: 36 });
  }

  // ---- «Фильм года» (modes/premiere.js): все звуки идут в свою шину, чтобы оборвать показ разом ----
  let reel = null;
  function bus() {
    ac();
    if (!reel) { reel = ctx.createGain(); reel.connect(master); }
    return reel;
  }
  const film = {
    // ракорд: щелчок на цифру, перед темнотой — короткий писк, как на настоящей плёнке
    leader(last) {
      const dest = bus(), t = ctx.currentTime;
      noiseHit(t, { freq: 1300, q: 2, peak: 0.25, decay: 0.05, dest });
      if (last) tone(t, { freq: 1000, type: 'sine', peak: 0.12, attack: 0.002, decay: 0.09, dest });
    },
    // свет включили или выключили
    lamp() {
      const dest = bus(), t = ctx.currentTime;
      noiseHit(t, { freq: 2400, q: 4, peak: 0.3, decay: 0.03, dest });
      tone(t + 0.01, { freq: 120, type: 'sine', peak: 0.14, attack: 0.004, decay: 0.3, glide: 70, dest });
    },
    // фильм встал на стол: щипок, вместе они складываются в мелодию года
    note(i) {
      const dest = bus(), t = ctx.currentTime, c = CHORDS[Math.floor(i / 8) % 4];
      tone(t, { freq: hz(c[ARP[i % 8]] + 12), type: 'triangle', peak: 0.1, decay: 0.7, dest });
      noiseHit(t, { freq: 900, q: 1.5, peak: 0.08, decay: 0.05, dest });
    },
    // мягкий аккорд на смену кадра
    chord(i, sec = 3.4) {
      const dest = bus(), t = ctx.currentTime, c = CHORDS[i % 4];
      tone(t, { freq: hz(c[0] - 12), type: 'sine', peak: 0.16, attack: 0.05, decay: sec, dest });
      c.forEach((n, k) => tone(t + k * 0.03, { freq: hz(n), type: 'triangle', peak: 0.035, attack: 0.25, decay: sec, dest }));
    },
    // удар на названии: низкий бум и долгий хвост
    hit() {
      const dest = bus(), t = ctx.currentTime;
      tone(t, { freq: 96, type: 'sine', peak: 0.55, attack: 0.004, decay: 1.6, glide: 34, dest });
      noiseHit(t, { freq: 260, q: 0.6, type: 'lowpass', peak: 0.4, decay: 0.45, dest });
      [45, 52, 57, 64].forEach(n => tone(t, { freq: hz(n), type: 'triangle', peak: 0.06, attack: 0.01, decay: 3, dest }));
    },
    // бумага рвётся сверху вниз
    rip() {
      const dest = bus(), t = ctx.currentTime;
      for (let i = 0; i < 16; i++) noiseHit(t + i * 0.022, { freq: 5200 - i * 200, q: 0.8, peak: 0.1 + (i % 3) * 0.05, decay: 0.05, dest });
      tone(t + 0.36, { freq: 90, type: 'sine', peak: 0.3, attack: 0.004, decay: 0.5, glide: 45, dest });
    },
    // дробь: нарастает sec секунд и обрывается
    roll(sec) {
      const dest = bus(), t = ctx.currentTime;
      for (let x = 0; x < sec; x += 0.045) noiseHit(t + x, { freq: 1500 + (x * 22 | 0) % 2 * 260, q: 0.9, peak: 0.03 + 0.15 * (x / sec) ** 2, decay: 0.06, dest });
      tone(t, { freq: 55, type: 'sine', peak: 0.12, attack: sec * 0.9, decay: 0.1, dest });
    },
    fanfare() {
      const dest = bus(), t = ctx.currentTime;
      [[0, 60], [0.14, 60], [0.28, 60], [0.42, 67], [0.42, 64], [0.42, 72]].forEach(([d, n]) => tone(t + d, { freq: hz(n + 12), type: 'sawtooth', peak: 0.055, attack: 0.012, decay: d > 0.4 ? 2 : 0.13, dest }));
      [48, 55, 60, 64, 67, 76].forEach(n => tone(t + 0.42, { freq: hz(n), type: 'triangle', peak: 0.08, attack: 0.02, decay: 2.6, dest }));
      noiseHit(t + 0.42, { freq: 6500, type: 'highpass', q: 0.5, peak: 0.12, decay: 0.45, dest });
    },
    stop() {
      if (!reel) return;
      const g = reel, t = ctx.currentTime; reel = null;
      g.gain.setValueAtTime(1, t); g.gain.linearRampToValueAtTime(0, t + 0.3);
      setTimeout(() => g.disconnect(), 400);
    },
  };

  // ---- музыка заставки финала: нарезка трека, выровненная по её секундам (public/sfx/finale.mp3, modes/show.js showFinale) ----
  const songs = {};
  function load(url) {
    ac();
    // громкость записи выравниваем по среднему уровню: нарезки приходят разной громкости
    return songs[url] ||= fetch(url).then(r => (r.ok ? r.arrayBuffer() : Promise.reject(r.status))).then(b => ctx.decodeAudioData(b)).then(buf => {
      const ch = buf.getChannelData(0);
      let sum = 0, peak = 0;
      for (let i = 0; i < ch.length; i += 4) { sum += ch[i] * ch[i]; peak = Math.max(peak, Math.abs(ch[i])); }
      const rms = Math.sqrt(sum / (ch.length / 4)) || 1e-4;
      return { buf, gain: Math.min(0.2 / rms, 0.85 / (peak || 1)) };
    }).catch(() => { delete songs[url]; return null; });
  }
  let song = null;
  // at() — с какой секунды записи играть в момент старта: зашедший посреди заставки слышит её с того же места
  async function songPlay(url, at) {
    songFade(0.15);
    const me = song = {};
    const s = await load(url);
    if (!s || song !== me) return;
    const off = Math.max(0, at());
    if (off > s.buf.duration - 1) return;
    const t = ctx.currentTime, g = ctx.createGain(), src = ctx.createBufferSource();
    src.buffer = s.buf;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(s.gain, t + (off > 0.3 ? 0.8 : 0.02));
    src.connect(g).connect(master);
    src.start(t, off);
    Object.assign(me, { src, g });
  }
  // уход без обрыва: громкость спадает по экспоненте (за tau секунд — примерно втрое), хвост тихо звучит под стартом колеса
  function songFade(tau = 1) {
    const s = song;
    song = null;
    if (!s?.g) return;
    const t = ctx.currentTime;
    s.g.gain.cancelScheduledValues(t);
    s.g.gain.setValueAtTime(Math.max(0.0001, s.g.gain.value), t);
    s.g.gain.setTargetAtTime(0, t, tau);
    setTimeout(() => { try { s.src.stop(); } catch {} }, tau * 6000);
  }

  window.Sfx = {
    unlock: ac, tick, beep, win, out, splat, caw, heart, coin, pay, saved, lamp, thud, rise, burn, glass, dust, volt, pull, zap, thunder, snap, grind, rewind, ashes, beam, marble, bumper, cannon, popcorn, pane, whoosh,
    spinStart, spinStop: () => spinStop(false),
    preload: load, songPlay, songFade, film,
  };
})();
