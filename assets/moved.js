// 404 page: an address that was changed leads on to the new one. The own page that is not built yet (/~/<handle>/) is shown here, empty or with
// the pictures that are not built (person.js). Albums used to lie at /<album>/ (now /album/<album>/), the old own page was /mein/,
// and a picture that was renamed has a new address; the old one still ends with the last six characters of its id (looked up in photos.json).
import { el } from './ui.js'

const missing = document.querySelector('[data-missing]')
const path = location.pathname.replace(/\/+$/, '')
const segments = path.split('/').filter(Boolean)
const tail = segments[segments.length - 1]?.match(/-([0-9a-z]{6})$/)

const json = (url) => fetch(url).then((response) => response.json())
const go = (url) => location.replace(url)

/** The page of the signed-in person, which has no built page yet: the same as a built one, without pictures (person.js adds the ones that are not built). */
function ownPage({ handle, name } = {}) {
  const { id, files, api } = missing.dataset
  document.title = `${name || handle} – ${document.title.split(' – ').pop()}`
  const page = el('div', {},
    el('a', { className: 'back', href: '/', textContent: '← Alle Alben' }),
    el('h1', { className: 'title', textContent: name || handle }),
    el('p', { className: 'subtitle', textContent: '0 Fotos' }),
    el('div', { id: 'person' }, el('ul', { className: 'rows' })))
  const person = page.querySelector('#person')
  Object.assign(person.dataset, { handle, id, files, api })
  page.querySelector('.subtitle').dataset.count = '0'
  missing.replaceWith(page)
  return import('./person.js')
}

async function find() {
if (path === '/mein') return go('/')
  if (segments.length === 2 && segments[0] === '~') {
    const me = await fetch(`${missing.dataset.id}/session`, { credentials: 'include' }).then((r) => (r.ok ? r.json() : null))
    if (me?.handle === segments[1]) return ownPage(me)
  }
  if (segments.length === 1) {
    const slugs = await json('/albums.json')
    if (slugs.includes(segments[0])) return go(`/album/${segments[0]}/`)
  }
  if (tail) {
    const urls = await json('/photos.json')
    const id = Object.keys(urls).find((key) => key.endsWith(tail[1]))
    if (id) return go(urls[id])
  }
  missing.hidden = false
}

if (missing && (path === '/mein' || segments.length === 1 || tail || (segments.length === 2 && segments[0] === '~'))) {
  missing.hidden = true
  find().catch(() => { missing.hidden = false })
}
