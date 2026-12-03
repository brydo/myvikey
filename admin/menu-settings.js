(function () {
  var form = document.getElementById('menuSettings');
  var sections = document.getElementById('sections');
  var logoInput = document.getElementById('menuLogo');
  var removeLogo = document.getElementById('removeMenuLogo');
  var preview = document.getElementById('menuLogoPreview');
  var status = document.getElementById('menuStatus');
  var save = document.getElementById('saveMenuSettings');
  var reset = document.getElementById('resetMenuSettings');
  var currentLogo = '';
  var defaults = {
    background: '#121212', card: '#1e1e1e', hover: '#2a2a2a', panel: '#181818',
    text: '#ffffff', muted: '#b3b3b3', border: '#333333', accent: '#e50914',
    price: '#ffb703', footer: '#121a1c'
  };

  function setEnabled(enabled) {
    save.disabled = !enabled;
    reset.disabled = !enabled;
  }

  function showAppearance(appearance) {
    Object.keys(defaults).forEach(function (key) { form.elements[key].value = appearance.colours[key]; });
    currentLogo = appearance.logo;
    preview.hidden = !currentLogo;
    if (currentLogo) preview.src = currentLogo;
    else preview.removeAttribute('src');
    logoInput.value = '';
    removeLogo.checked = false;
  }

  async function load() {
    setEnabled(false);
    status.textContent = 'Loading menu appearance…';
    try {
      var response = await fetch('/api/menu-appearance', { cache: 'no-store' });
      var data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || 'Unable to load menu appearance.');
      if (sections.hidden) return;
      showAppearance(data.appearance);
      status.textContent = '';
      setEnabled(true);
    } catch (error) {
      status.textContent = error.message || 'Unable to load menu appearance. Sign in again to retry.';
    }
  }

  async function resizeLogo(file) {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 10000000) {
      throw new Error('Choose a PNG, JPEG or WebP image under 10 MB.');
    }
    var bitmap = await createImageBitmap(file);
    try {
      var scale = Math.min(1, 500 / Math.max(bitmap.width, bitmap.height));
      var canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      var data = canvas.toDataURL('image/png');
      if (data.length > 450000) throw new Error('Logo is too detailed. Please choose a smaller image.');
      return data;
    } finally {
      bitmap.close();
    }
  }

  async function persist(appearance) {
    var response = await fetch('/api/menu-appearance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Admin-Session': sessionStorage.getItem('adminSessionToken') || '' },
      body: JSON.stringify(appearance)
    });
    var data = await response.json();
    if (!response.ok || !data.success) throw new Error(data.error || 'Unable to save menu appearance.');
    showAppearance(data.appearance);
    status.textContent = 'Saved. Changes may take a little time to appear everywhere.';
  }

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    setEnabled(false);
    status.textContent = 'Saving…';
    try {
      if (removeLogo.checked && logoInput.files.length) throw new Error('Choose a new logo or remove the current one, not both.');
      var colours = {};
      Object.keys(defaults).forEach(function (key) { colours[key] = form.elements[key].value; });
      var logo = removeLogo.checked ? '' : currentLogo;
      if (logoInput.files.length) logo = await resizeLogo(logoInput.files[0]);
      await persist({ colours: colours, logo: logo });
    } catch (error) {
      status.textContent = error.message || 'Unable to save menu appearance.';
    } finally {
      if (!sections.hidden) setEnabled(true);
    }
  });

  reset.addEventListener('click', async function () {
    setEnabled(false);
    status.textContent = 'Restoring defaults…';
    try {
      await persist({ colours: defaults, logo: '' });
    } catch (error) {
      status.textContent = error.message || 'Unable to restore defaults.';
    } finally {
      if (!sections.hidden) setEnabled(true);
    }
  });

  document.addEventListener('admin-session-change', function (event) {
    if (event.detail.signedIn) load();
    else { setEnabled(false); status.textContent = ''; }
  });
  if (!sections.hidden) load();
})();
