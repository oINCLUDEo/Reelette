// Монеты: анимации кошелька. Подключение и данные — в app.js (кошелёк в панели, ставки в карточке фильма).
// Приёмы (короткий ресерч): число меняется прокруткой цифр — вверх, когда растёт, вниз, когда уменьшается (Coinbase RollingNumber);
// монетки летят к счётчику по дуге с разбросом по времени, и счётчик прибавляет по мере того, как они долетают;
// сам кошелёк на миг приподнимается и успокаивается. Без движения (системная настройка или лёгкий режим) — только смена числа.
(() => {
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('fx-lite');
  const EASE = 'cubic-bezier(.23, 1, .32, 1)';
  const fmt = n => Math.max(0, Math.round(n)).toLocaleString('ru');
  const ICON = '<svg viewBox="0 0 24 24" class="coin-ico" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v9M9.5 9.8c0-1.1 1.1-1.8 2.5-1.8s2.5.7 2.5 1.8-1.1 1.6-2.5 1.8-2.5.7-2.5 1.8 1.1 1.8 2.5 1.8 2.5-.7 2.5-1.8"/></svg>';

  // Прокрутка цифр: меняются только разряды, которые правда поменялись; правые трогаются раньше левых
  function roll(el, value) {
    const next = fmt(value), prev = el.dataset.v ?? '';
    if (prev === next) return;
    el.dataset.v = next;
    el.setAttribute('aria-label', next);
    if (!prev || calm() || prev.length !== next.length) { el.textContent = next; return; }
    const up = Number(next.replace(/\D/g, '')) > Number(prev.replace(/\D/g, ''));
    el.textContent = '';
    [...next].forEach((ch, i) => {
      const slot = document.createElement('span');
      slot.className = 'roll-slot';
      const now = document.createElement('span');
      now.textContent = ch;
      slot.append(now);
      el.append(slot);
      if (ch === prev[i]) return;
      const old = document.createElement('span');
      old.className = 'roll-old';
      old.textContent = prev[i];
      slot.append(old);
      const d = (next.length - 1 - i) * 40, dir = up ? 1 : -1;
      const opt = { duration: 420, delay: d, easing: EASE, fill: 'backwards' };
      now.animate([{ transform: `translateY(${dir * 100}%)`, opacity: 0 }, { transform: 'none', opacity: 1 }], opt);
      old.animate([{ transform: 'none', opacity: 1 }, { transform: `translateY(${-dir * 100}%)`, opacity: 0 }], { ...opt, fill: 'forwards' })
        .finished.then(() => old.remove()).catch(() => {});
    });
  }

  // Кошелёк на миг приподнимается: значок монеты пружинит, число подсвечивается цветом прихода или ухода
  function bump(row, delta) {
    if (calm()) return;
    row.querySelector('.coin-ico')?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.35) rotate(-12deg)' }, { transform: 'scale(1)' }],
      { duration: 480, easing: 'cubic-bezier(.34, 1.56, .64, 1)' });
    row.classList.remove('gain', 'spend');
    void row.offsetWidth; // перезапуск подсветки, если события идут подряд
    row.classList.add(delta > 0 ? 'gain' : 'spend');
  }

  // Подпись на месте названия строки: «+20 · Выпал ваш фильм» проявляется и через 1,8 с уходит, название возвращается
  function note(row, delta, reason) {
    // у строки подпись встаёт на место названия; у пилюли — всплывает над ней, число остаётся видно
    const lb = row.querySelector('.lb');
    row.querySelector('.coin-note')?.remove();
    const n = document.createElement('span');
    n.className = 'coin-note ' + (delta > 0 ? 'gain' : 'spend');
    n.innerHTML = `<b>${delta > 0 ? '+' : '−'}${fmt(Math.abs(delta))}</b>${reason ? `<span>${reason.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])}</span>` : ''}`;
    row.append(n);
    if (calm()) { if (lb) lb.style.opacity = 0; setTimeout(() => { n.remove(); if (lb) lb.style.opacity = ''; }, 1800); return; }
    lb?.getAnimations().forEach(a => a.cancel());
    const hide = lb?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, fill: 'forwards' });
    n.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 200, delay: 100, easing: EASE, fill: 'backwards' });
    setTimeout(() => {
      if (!n.isConnected) return; // уже сменила следующая подпись
      n.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(-6px)' }], { duration: 140, fill: 'forwards' }).finished.then(() => n.remove());
      if (!lb) return;
      const show = lb.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay: 120, easing: EASE, fill: 'backwards' });
      hide.cancel();
      show.finished.catch(() => {});
    }, 1800);
  }

  // Монетки летят из точки (x, y) к значку кошелька по дуге; onLand(i) — когда долетела i-я
  function burst(x, y, target, count, onLand) {
    const to = target.getBoundingClientRect();
    if (!to.width || calm()) { for (let i = 0; i < count; i++) onLand(i); return; }
    const tx = to.left + to.width / 2, ty = to.top + to.height / 2;
    for (let i = 0; i < count; i++) {
      const c = document.createElement('i');
      c.className = 'coin-fly';
      document.body.append(c);
      // разброс старта и высоты дуги: россыпь, а не очередь
      const sx = x + (Math.random() - .5) * 60, sy = y + (Math.random() - .5) * 40;
      const cx = (sx + tx) / 2 + (Math.random() - .5) * 120, cy = Math.min(sy, ty) - 80 - Math.random() * 80;
      const frames = [];
      for (let k = 0; k <= 12; k++) {
        const t = k / 12, u = 1 - t;
        const px = u * u * sx + 2 * u * t * cx + t * t * tx, py = u * u * sy + 2 * u * t * cy + t * t * ty;
        frames.push({ transform: `translate(${px - 8}px, ${py - 8}px) scale(${t < .15 ? .4 + t * 4 : 1 - t * .45})`, opacity: t < .1 ? t * 10 : 1, offset: t });
      }
      c.animate(frames, { duration: 760, delay: i * 70, easing: 'cubic-bezier(.45, 0, .55, 1)', fill: 'backwards' })
        .finished.then(() => { c.remove(); onLand(i); }).catch(() => c.remove());
    }
  }

  window.Coins = { ICON, roll, bump, note, burst, fmt };
})();
