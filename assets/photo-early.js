// Runs before the page is first painted (a plain script right after the page): whoever owns the picture, as this browser knows it (see store.js),
// sees the owner's view and the latest texts at once. The page itself is built from the data repository and may be older than the last change.
// Whether the person really owns the picture is checked afterwards by photo.js, which only changes content, never the layout.
;(function () {
  var root = document.querySelector('.viewer')
  if (!root) return
  var licenses = JSON.parse(root.dataset.licenses || '[]')

  /** Puts the texts of a picture (title, description, license) into the page. */
  window.applyPicture = function (picture) {
    var title = root.querySelector('[data-field="title"]')
    var caption = root.querySelector('[data-field="caption"]')
    var license = root.querySelector('[data-field="license"]')
    if (title && picture.title) title.textContent = picture.title
    if (caption && picture.caption !== undefined) {
      caption.textContent = picture.caption
      caption.hidden = !picture.caption
    }
    if (license) {
      var found = licenses.filter(function (l) { return l[0] === (picture.license || 'all_rights') })[0]
      if (!found) return
      if (found[2]) {
        var link = document.createElement('a')
        link.href = found[2]
        link.rel = 'license'
        link.textContent = found[1]
        license.replaceChildren(link)
      } else {
        license.textContent = found[1]
      }
    }
  }

  var store
  try {
    store = JSON.parse(localStorage.getItem('photos-mine'))
  } catch (e) {}
  var mine = store && store.pictures && store.pictures[root.dataset.photo]
  window.mineAtStart = mine
  if (!mine) return
  window.applyPicture(mine)
  root.querySelector('.owner').hidden = false
})()
