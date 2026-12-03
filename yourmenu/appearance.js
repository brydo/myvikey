(function () {
  var properties = {
    background: '--bg-dark', card: '--card-bg', hover: '--hover-bg', panel: '--panel-bg',
    text: '--text-main', muted: '--text-sub', border: '--border-color', accent: '--accent-color',
    price: '--price-color', footer: '--footer-bg'
  };
  var image = document.getElementById('shopLogo');
  var placeholder = document.querySelector('.brand-logo');
  var status = document.getElementById('appearanceStatus');

  fetch('/api/menu-appearance', { cache: 'no-store' }).then(function (response) {
    if (!response.ok) throw new Error('Unable to load menu appearance.');
    return response.json();
  }).then(function (data) {
    if (!data.success || !data.appearance || !data.appearance.colours) throw new Error('Invalid menu appearance.');
    Object.keys(properties).forEach(function (key) {
      var value = data.appearance.colours[key];
      if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) throw new Error('Invalid menu colour.');
      document.documentElement.style.setProperty(properties[key], value);
    });
    if (data.appearance.logo) {
      image.onload = function () { image.hidden = false; placeholder.hidden = true; };
      image.onerror = function () { status.textContent = 'The shop logo could not be loaded.'; status.hidden = false; };
      image.src = data.appearance.logo;
    }
  }).catch(function (error) {
    console.error('Menu appearance:', error);
    status.textContent = 'Menu appearance is unavailable; showing default colours.';
    status.hidden = false;
  });
})();
