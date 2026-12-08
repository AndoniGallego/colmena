try {
  var t = JSON.parse(localStorage.getItem('orq.theme'))
  if (t === 'light' || t === 'dark') {
    document.documentElement.dataset.theme = t
    document.querySelectorAll('meta[name="theme-color"]').forEach(function (m) { m.content = t === 'light' ? '#f3f5f1' : '#0c0e0d' })
  }
} catch (e) {}
