/* Snapvere by Brendigo — persisted download activity and accessible count-up. */
(() => {
  'use strict';
  const panel = document.getElementById('download-stats');
  const downloads = document.getElementById('download-count');
  const installers = document.getElementById('installer-count');
  const users = document.getElementById('downloader-count');
  const metric = document.getElementById('downloader-metric');
  const status = document.getElementById('stats-status');
  if (!panel || !downloads || !installers || !users || !metric || !status) return;
  const baseline = Number(panel.dataset.releaseDownloads);
  if (!Number.isSafeInteger(baseline) || baseline < 0) return;
  const fmt = new Intl.NumberFormat('en');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const states = new Map();
  let visible = false, pending = false, last = 0;
  function write(el, value, suffix) {
    const text = fmt.format(value) + suffix;
    el.textContent = text;
    if (el === downloads) users.textContent = text;
  }
  function display(el, value, suffix = '', animate = true) {
    const prior = states.get(el);
    if (prior && prior.target === value && prior.suffix === suffix && animate) return;
    if (prior && prior.frame !== null) cancelAnimationFrame(prior.frame);
    const state = {target: value, suffix, current: prior?.current ?? value, frame: null};
    states.set(el, state);
    const finish = () => { state.current = value; write(el, value, suffix); state.frame = null; };
    if (!visible || !animate || reduced.matches || document.hidden) { finish(); return; }
    const from = prior?.current ?? 0;
    if (from === value) { finish(); return; }
    const duration = Math.abs(value - from) < 10 ? 350 : 1050;
    const start = performance.now();
    const tick = now => {
      if (states.get(el) !== state) return;
      if (reduced.matches || document.hidden) { finish(); return; }
      const p = Math.min(1, Math.max(0, (now - start) / duration));
      if (p === 1) { finish(); return; }
      state.current = Math.round(from + (value - from) * (1 - Math.pow(1 - p, 3)));
      write(el, state.current, suffix);
      state.frame = requestAnimationFrame(tick);
    };
    state.current = from;
    write(el, from, suffix);
    state.frame = requestAnimationFrame(tick);
  }
  let total = baseline, suffix = '+';
  function announce() {
    const message = `${fmt.format(total)}${suffix} recorded downloads; 4 installer options` + '.';
    if (status.textContent !== message) status.textContent = message;
  }
  function render() {
    metric.hidden = false;
    display(downloads, total, suffix);
    display(installers, 4);
    announce();
  }
  function enter() {
    if (visible) return;
    visible = true;
    // Initial animation starts from zero even when an early fetch already rendered the final value.
    states.clear();
    render();
  }
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { observer.disconnect(); enter(); }
    }, {threshold: 0.15});
    observer.observe(panel);
  } else enter();
  reduced.addEventListener?.('change', () => {
    if (reduced.matches) for (const [el, state] of states) display(el, state.target, state.suffix, false);
  });
  async function refresh() {
    if (pending || Date.now() - last < 2000 || document.hidden) return;
    pending = true;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const r = await fetch('/stats', {cache: 'no-store', credentials: 'omit', signal: ctrl.signal});
      if (!r.ok) return;
      const s = await r.json();
      if (!Number.isSafeInteger(s.downloads_started) || s.downloads_started < 0 || !Number.isSafeInteger(baseline + s.downloads_started)) return;
      const next = baseline + s.downloads_started;
      if (next < total) return;
      total = next;
      suffix = '';
      render();
      last = Date.now();
    } catch { /* Retain the last known count on network errors. */ }
    finally { clearTimeout(timer); pending = false; }
  }
  refresh();
  window.addEventListener('pageshow', refresh);
  window.addEventListener('focus', refresh);
  document.addEventListener('visibilitychange', refresh);
  setInterval(refresh, 60000);
})();
