window.tailwind = window.tailwind || {};
window.tailwind.config = {
  darkMode: ['selector', '[data-theme="dark"]']
};
(() => {
  const gf = document.getElementById('fiber-google-fonts-css');
  if (!gf || gf.media === 'all') return;
  const enable = () => { gf.media = 'all'; };
  gf.addEventListener('load', enable, { once: true });
  if (gf.sheet) enable();
  else window.setTimeout(enable, 450);
})();

