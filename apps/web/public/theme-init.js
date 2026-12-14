(function () {
  try {
    var saved = localStorage.getItem('shutterpulse-theme');
    var meta = document.querySelector('meta[name="color-scheme"]');
    if (saved === 'light' || saved === 'dark') {
      if (meta) meta.content = saved;
      document.documentElement.dataset.theme = saved;
    } else {
      if (meta) meta.content = 'light';
      document.documentElement.dataset.theme = 'light';
    }
  } catch (e) {
    document.documentElement.dataset.theme = 'light';
  }
})();
