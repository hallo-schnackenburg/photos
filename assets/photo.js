// The page of a picture: the arrow keys go to the neighbours, Esc back to the album; whoever owns the picture can change its title and description
// right there, and remove it.
import { el, ask, worker, whoAmI, grow } from './ui.js'

const root = document.querySelector('.viewer')
const { photo: ID, id: IDBASE, api: API, album: ALBUM, albumName: ALBUM_NAME } = root.dataset

/** Where the person came from, so the back button leads there: the stream, the start page or the album, kept across the steps from picture to picture. */
function origin() {
  const key = 'photos-origin'
  const fallback = { href: ALBUM, label: ALBUM_NAME }
  let ref
  try {
    ref = document.referrer && new URL(document.referrer).origin === location.origin ? new URL(document.referrer).pathname : undefined
  } catch {}
  const parts = (ref || '').split('/').filter(Boolean)
  let found
  if (ref === '/mein/') found = { href: '/mein/', label: 'Meine Fotos' }
  else if (ref === '/') found = { href: '/', label: 'Alle Alben' }
  else if (parts.length === 1 && ref === ALBUM) found = fallback
  else if (parts.length === 2 || ref === location.pathname) {
    try {
      found = JSON.parse(sessionStorage.getItem(key))
    } catch {}
  }
  found = found?.href ? found : fallback
  try {
    sessionStorage.setItem(key, JSON.stringify(found))
  } catch {}
  return found
}

const from = origin()
const back = root.querySelector('a.back')
back.href = from.href
back.textContent = `← ${from.label}`

document.addEventListener('keydown', (event) => {
  if (event.target.closest?.('textarea, input, dialog') || event.metaKey || event.ctrlKey || event.altKey) return
  if (event.key === 'ArrowLeft') root.querySelector('[rel="prev"]')?.click()
  else if (event.key === 'ArrowRight') root.querySelector('[rel="next"]')?.click()
  else if (event.key === 'Escape') location.href = from.href
})

async function ownerTools() {
  const me = await whoAmI(IDBASE)
  if (!me?.handle) return
  const call = worker(API, IDBASE)
  let picture
  try {
    picture = (await call('GET', '/photos/mine')).pictures.find((p) => p.id === ID)
  } catch {
    return
  }
  if (!picture) return

  const status = el('p', { className: 'status', role: 'status' })
  const say = (text) => (status.textContent = text)
  const field = (name, current, placeholder, className) => {
    const area = el('textarea', { rows: 1, value: current || '', placeholder, className: `edit ${className}` })
    area.addEventListener('input', () => grow(area))
    area.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault()
        area.blur()
      }
    })
    area.addEventListener('change', async () => {
      try {
        await call('PATCH', `/photos/pictures/${ID}`, { [name]: area.value })
        picture[name] = area.value
        say('')
      } catch (error) {
        area.value = picture[name] || ''
        say(error.message)
      }
      grow(area)
    })
    return area
  }
  const title = field('title', root.querySelector('[data-field="title"]').textContent, 'Titel', 'title')
  const caption = field('caption', root.querySelector('[data-field="caption"]')?.textContent, 'Beschreibung hinzufügen', 'caption')
  root.querySelector('[data-field="title"]').replaceWith(title)
  const old = root.querySelector('[data-field="caption"]')
  old ? old.replaceWith(caption) : title.after(caption)

  const remove = el('button', { type: 'button', className: 'danger', textContent: 'Foto löschen' })
  remove.addEventListener('click', async () => {
    if (!(await ask('Foto löschen?', 'Ja, löschen', 'Nein'))) return
    try {
      await call('DELETE', `/photos/pictures/${ID}`)
    } catch (error) {
      if (error.status !== 404) return say(error.message)
    }
    location.href = '/mein/'
  })
  root.querySelector('.owner').replaceChildren(status, remove)
  root.querySelector('.owner').hidden = false
  requestAnimationFrame(() => [title, caption].forEach(grow))
}

ownerTools()
