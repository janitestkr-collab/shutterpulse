(function () {
  try {
    var saved = localStorage.getItem('shutterpulse-theme');
    if (saved === 'light' || saved === 'dark') {
      var meta = document.querySelector('meta[name="color-scheme"]');
      if (meta) meta.content = saved;
      document.documentElement.dataset.theme = saved;
    } else {
      document.documentElement.dataset.theme = 'dark';
    }
  } catch (e) {
    document.documentElement.dataset.theme = 'dark';
  }
})();
