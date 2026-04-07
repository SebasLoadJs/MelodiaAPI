(function () {
  window.MelodiaApp.ready.then(async () => {
    let base = location.origin;
    try {
      const res = await fetch('/api/status');
      if (res.ok) {
        const data = await res.json();
        const configured = data && data.result && typeof data.result.baseUrl === 'string'
          ? data.result.baseUrl.trim()
          : '';
        if (configured) base = configured.replace(/\/$/, '');
      }
    } catch {
      // ignore
    }

    const a = document.getElementById('docsBaseUrl');
    const b = document.getElementById('docsStatusJson');
    const c = document.getElementById('docsApiStatus');
    if (a) a.textContent = base;
    if (b) b.textContent = base + '/status.json';
    if (c) c.textContent = base + '/api/status';

    const links = Array.from(document.querySelectorAll('.docs-link[href^="#"]'));
    const sections = Array.from(document.querySelectorAll('[data-docs-section]'));

    if (!links.length || !sections.length) return;

    try { links[0].classList.add('active'); } catch {}

    links.forEach((link) => {
      link.addEventListener('click', () => {
        links.forEach((l) => l.classList.remove('active'));
        link.classList.add('active');
      });
    });

    if (!('IntersectionObserver' in window)) return;

    const io = new IntersectionObserver(
      (entries) => {
        let current = null;
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          current = entry.target && entry.target.id ? entry.target.id : null;
        });
        if (!current) return;
        links.forEach((link) => {
          const href = String(link.getAttribute('href') || '').replace(/^#/, '');
          link.classList.toggle('active', href === current);
        });
      },
      {
        root: null,
        threshold: 0.25,
        rootMargin: '-18% 0px -58% 0px'
      }
    );

    sections.forEach((section) => {
      try { io.observe(section); } catch {}
    });
  });
})();
