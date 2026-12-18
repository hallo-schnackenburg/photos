// The page of one of the person's own pictures that is not built yet (/foto/#<id>): runs before the first paint and fills the page of a picture
// (see photo.html.erb) from this browser's store; photo-early.js and photo.js then work on it like on a built page. Once the picture is built
// (photos.json knows its address) the page leads on to the built one; a picture the store does not know leads to the 404 page.
;(function () {
  var root = document.querySelector('.viewer')
  var id = location.hash.slice(1)
  var store
  try {
    store = JSON.parse(localStorage.getItem('photos-mine'))
  } catch (e) {}
  var picture = store && store.pictures && store.pictures[id]
  if (!picture || !picture.preview) return location.replace('/404.html')
  root.dataset.photo = id

  var base = root.dataset.files
  var image = root.querySelector('.frame img')
  image.src = base + '/' + (picture.web || picture.preview)
  image.alt = picture.alt || picture.title || ''
  root.querySelector('.stage').style.setProperty('--photo', "url('" + image.src + "')")
  document.title = (picture.title || 'Foto') + ' \u2013 ' + document.title

  var by = root.querySelector('[data-field="by"]')
  var name
  try {
    name = sessionStorage.getItem('photos-person:' + store.handle)
  } catch (e) {}
  var chip = document.createElement('a')
  chip.className = 'chip'
  chip.href = '/~/' + store.handle + '/'
  chip.textContent = name || store.handle
  by.append(chip)

  // The neighbours in the order of the page the person came from (person.js keeps it).
  var order = []
  try {
    order = JSON.parse(sessionStorage.getItem('photos-pending-order')) || []
  } catch (e) {}
  var at = order.indexOf(id)
  var frame = root.querySelector('.frame')
  ;[['prev', at - 1, 'Voriges Foto'], ['next', at + 1, 'N\u00e4chstes Foto']].forEach(function (step) {
    var target = at >= 0 && order[step[1]]
    if (!target) return
    var link = document.createElement('a')
    link.className = 'step ' + step[0]
    link.rel = step[0]
    link.href = '/foto/#' + target
    link.setAttribute('aria-label', step[2])
    frame.append(link)
  })
  window.addEventListener('hashchange', function () {
    location.reload()
  })

  fetch('/photos.json')
    .then(function (response) { return response.ok ? response.json() : {} })
    .then(function (urls) { if (urls[id]) location.replace(urls[id]) })
    .catch(function () {})
})()
