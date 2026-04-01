(function () {
  window.MelodiaApp.ready.then(async () => {
    const gallery = document.getElementById('snoopyGallery');
    if (!gallery) return;

    let settings;
    try {
      settings = await window.MelodiaApp.whenSettings();
    } catch {
      settings = null;
    }

    const images = settings && Array.isArray(settings.snoopyImages) ? settings.snoopyImages : [];
    gallery.innerHTML = '';

    if (!images.length) {
      gallery.innerHTML = '<div class="status-empty">No hay imagenes configuradas en <code>snoopyImages</code>.</div>';
      return;
    }

    images.forEach((image, index) => {
      const card = document.createElement('article');
      card.className = 'snoopy-card rounded-2xl overflow-hidden bg-white/80 dark:bg-slate-900/40 backdrop-blur border border-white/70 dark:border-white/10 shadow-md';
      card.innerHTML = `
        <img src="${String(image)}" alt="Snoopy ${index + 1}" class="snoopy-card-image w-full h-56 object-cover" loading="lazy" />
        <div class="snoopy-card-body p-4 flex items-center justify-between">
          <p class="snoopy-card-title text-sm font-semibold text-slate-700 dark:text-slate-200 m-0">Snoopy #${index + 1}</p>
          <a href="${String(image)}" target="_blank" rel="noopener noreferrer" class="snoopy-card-link text-xs px-3 py-1 rounded-full bg-slate-900 text-white">Open</a>
        </div>
      `;
      gallery.appendChild(card);
    });
  });
})();
