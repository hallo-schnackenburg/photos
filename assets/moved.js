// 404 page: a picture that was renamed has a new address; the old one still ends with the last six characters of its id.
// Looks them up in photos.json and goes there. Shows the message only if there is no such picture.
const missing = document.querySelector('[data-missing]')
const tail = location.pathname.replace(/\/+$/, '').split('/').pop().match(/-([0-9a-z]{6})$/)
if (tail && missing) {
  missing.hidden = true
  fetch('/photos.json')
    .then((response) => response.json())
    .then((urls) => {
      const id = Object.keys(urls).find((key) => key.endsWith(tail[1]))
      if (id) location.replace(urls[id])
      else missing.hidden = false
    })
    .catch(() => { missing.hidden = false })
}
