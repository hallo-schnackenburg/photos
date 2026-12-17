// The pictures this browser has taken out (store.js, key `photos-removed`). The pages are built from the data repository and show them until the next build:
// this script, at the end of every page and before the module scripts, takes their tiles away, corrects the counts, leaves the page of a removed picture,
// and forgets an entry once a build without the picture is out. Browsers that did not remove the picture show the pages as built until then.
;(function () {
  var KEY = 'photos-removed'
  var gone
  try {
    gone = JSON.parse(localStorage.getItem(KEY)) || {}
  } catch (e) {
    gone = {}
  }
  var ids = Object.keys(gone).filter(function (id) { return /^[0-9a-z]+$/i.test(id) })
  if (!ids.length) return

  var photos = function (n) { return n === 1 ? '1 Foto' : n + ' Fotos' }
  var recount = function (text, change) { return text.replace(/(\d+) Fotos?/, function (_, n) { return photos(Math.max(0, Number(n) + change)) }) }

  var tiles = 0
  ids.forEach(function (id) {
    document.querySelectorAll('ul.rows > li[data-id="' + id + '"]').forEach(function (tile) {
      tile.remove()
      tiles++
    })
  })
  var subtitle = document.querySelector('.subtitle')
  if (tiles && subtitle) {
    if (subtitle.dataset.count !== undefined) subtitle.dataset.count = Math.max(0, Number(subtitle.dataset.count) - tiles)
    subtitle.textContent = recount(subtitle.textContent, -tiles)
  }

  var viewer = document.querySelector('.viewer')
  var removedHere = viewer && gone[viewer.dataset.photo]
  if (removedHere) return location.replace(removedHere.handle ? '/~/' + removedHere.handle + '/' : '/')

  fetch('/photos.json')
    .then(function (response) { return response.json() })
    .then(function (built) {
      var albums = {}
      var kept = {}
      Object.keys(gone).forEach(function (id) {
        if (built[id]) {
          kept[id] = gone[id]
          if (gone[id].album) albums[gone[id].album] = (albums[gone[id].album] || 0) + 1
          document.querySelectorAll('a.step').forEach(function (link) {
            if (new URL(link.href).pathname === built[id]) link.remove()
          })
        } else if (!gone[id].sent) kept[id] = gone[id]
      })
      document.querySelectorAll('ul.albums > li').forEach(function (card) {
        var name = card.querySelector('.album-name')
        var meta = card.querySelector('.meta')
        if (name && meta && albums[name.textContent]) meta.textContent = recount(meta.textContent, -albums[name.textContent])
      })
      if (Object.keys(kept).length !== Object.keys(gone).length) {
        try {
          if (Object.keys(kept).length) localStorage.setItem(KEY, JSON.stringify(kept))
          else localStorage.removeItem(KEY)
        } catch (e) {}
      }
    })
    .catch(function () {})
})()
