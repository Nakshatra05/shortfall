(function () {
  const $ = (id) => document.getElementById(id),
    menu = $('menu'),
    nav = $('nav');
  function open(value) {
    nav.classList.toggle('open', value);
    menu.setAttribute('aria-expanded', String(value));
  }
  menu.onclick = () => open(!nav.classList.contains('open'));
  document.addEventListener('click', (e) => {
    if (!menu.contains(e.target)) open(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      open(false);
      menu.focus();
    }
  });
  const motion = matchMedia('(prefers-reduced-motion:no-preference)');
  if (motion.matches && matchMedia('(hover:hover)').matches) {
    const area = document.querySelector('.hero'),
      box = document.querySelector('.scene');
    area.addEventListener('pointermove', (e) => {
      const rect = area.getBoundingClientRect();
      box.style.setProperty('--mx', ((e.clientX - rect.left) / rect.width - 0.5) * 19 + 'px');
      box.style.setProperty('--my', ((e.clientY - rect.top) / rect.height - 0.5) * 17 + 'px');
    });
    area.addEventListener('pointerleave', () => {
      box.style.removeProperty('--mx');
      box.style.removeProperty('--my');
    });
  }
  if ('IntersectionObserver' in window && motion.matches) {
    const obs = new IntersectionObserver(
      (entries) =>
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.remove('prepare');
            obs.unobserve(e.target);
          }
        }),
      { rootMargin: '50px' },
    );
    document.querySelectorAll('.reveal').forEach((el) => {
      if (el.getBoundingClientRect().top > innerHeight) {
        el.classList.add('prepare');
        obs.observe(el);
      }
    });
  }
  for (let i = 0; i < 42; i++) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute(
      'd',
      `M -30 ${150 + 8 * i} C 270 ${-310 + 16 * i} 310 ${680 - 11 * i} 670 ${-30 + 7 * i}`,
    );
    $('waves').append(path);
  }
  document.querySelectorAll('[name="clause"]').forEach(
    (el) =>
      (el.onchange = () => {
        const res = ShortfallEngine.evaluate({
          invoice: 10000,
          credit: 9770,
          discountPct: 2,
          fee: 30,
          feeBearer: 'seller',
          sent: '2026-03-09',
          received: '2026-03-12',
          deadline: '2026-03-10',
          basis: el.value,
        });
        const ok = res.discountStatus === 'eligible';
        $('outcome').textContent = '$' + res.amountToQuery;
        $('badge').classList.toggle('ok', ok);
        $('badge').textContent = ok ? 'Supported' : 'Check with buyer';
        $('explanation').textContent = ok
          ? 'The buyer sent payment a day early. Both deductions match the agreement.'
          : 'The funds arrived two days after the deadline. Ask about the discount only.';
        if (motion.matches)
          $('outcome').animate(
            [
              { opacity: 0.35, transform: 'translateY(5px)' },
              { opacity: 1, transform: 'translateY(0)' },
            ],
            { duration: 300 },
          );
      }),
  );
  async function session() {
    try {
      const resp = await fetch('/api/service', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'session' }),
        cache: 'no-store',
      });
      if (!resp.ok) return;
      const { user } = await resp.json();
      if (!user) return;
      document.querySelectorAll('.login').forEach((a) => (a.hidden = true));
      document.querySelectorAll('.start,.navStart').forEach((a) => {
        a.href = '/workspace.html';
        a.textContent = 'My workspace';
      });
      document.querySelectorAll('.roles a').forEach((a) => {
        a.href = '/workspace.html';
        a.textContent = 'Open my workspace';
      });
    } catch {}
  }
  session();
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) location.reload();
  });
})();
