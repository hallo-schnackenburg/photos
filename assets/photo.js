// The page of a picture: the arrow keys go to the neighbours, Esc back to where the person came from. Whoever owns the picture sees the buttons
// "Bearbeiten" (title, description and license, saved together) and "Foto löschen". The owner's view comes from the browser's own store
// (photo-early.js, store.js) and is verified with the Worker afterwards.
import { el, ask, worker, whoAmI, grow, enlarge } from './ui.js'
import { load, save, put, takeOut, clear } from './store.js'

const root = document.querySelector('.viewer')
const { photo: ID, id: IDBASE, api: API, album: ALBUM, albumName: ALBUM_NAME } = root.dataset

/** The handle of the signed-in person as this browser knows it (see store.js). */
const mineHandle = () => load()?.handle

/** The name of the person whose page it was (kept by that page); the handle only when it is not known. */
function personName(handle) {
  try {
    return sessionStorage.getItem(`photos-person:${handle}`) || handle
  } catch {
    return handle
  }
}

/** Where the person came from, so the back button leads there: the own page, the start page or the album, kept across the steps from picture to picture. */
function origin() {
  const key = 'photos-origin'
  const fallback = { href: ALBUM, label: ALBUM_NAME }
  let ref
  try {
    ref = document.referrer && new URL(document.referrer).origin === location.origin ? new URL(document.referrer).pathname : undefined
  } catch {}
  const parts = (ref || '').split('/').filter(Boolean)
  let found
  if (parts[0] === '~' && parts.length === 2) found = { href: ref, label: parts[1] === mineHandle() ? 'Meine Fotos' : personName(parts[1]) }
  else if (ref === '/') found = { href: '/', label: 'Alle Alben' }
  else if (ref === ALBUM) found = fallback
  else if ((parts[0] === 'album' && parts.length === 3) || ref === location.pathname) {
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
const back = document.querySelector('.page-head .back')
back.href = from.href
back.textContent = `← ${from.label}`

document.addEventListener('keydown', (event) => {
  if (event.target.closest?.('textarea, input, dialog') || event.metaKey || event.ctrlKey || event.altKey) return
  if (event.key === 'ArrowLeft') root.querySelector('[rel="prev"]')?.click()
  else if (event.key === 'ArrowRight') root.querySelector('[rel="next"]')?.click()
  else if (event.key === 'Escape') location.href = from.href
})

const owner = root.querySelector('.owner')
const side = root.querySelector('.side')
const licenses = JSON.parse(root.dataset.licenses || '[]')
const call = worker(API, IDBASE)
let picture = window.mineAtStart // as the early script found it (the store may be emptied meanwhile by account.js)
let editing = false

const say = (text) => {
  owner.querySelector('.status')?.remove()
  if (text) owner.append(el('p', { className: 'status error', role: 'status', textContent: text }))
}

/** Asks the Worker whether the person owns the picture and what it looks like now; only texts change, nothing moves. */
async function verify() {
  const me = await whoAmI(IDBASE)
  if (!me?.handle) {
    clear()
    if (!editing) owner.hidden = true
    return
  }
  let list
  try {
    list = (await call('GET', '/photos/mine')).pictures
  } catch {
    return
  }
  save(me.handle, list)
  const found = list.find((p) => p.id === ID)
  if (!found) {
    picture = undefined
    owner.hidden = true
    return
  }
  picture = found
  owner.hidden = false
  if (!editing) window.applyPicture(picture)
}

function edit() {
  if (editing || !picture) return
  editing = true
  side.classList.add('editing')
  const buttons = [...owner.children]
  const title = root.querySelector('[data-field="title"]')
  const caption = root.querySelector('[data-field="caption"]')
  const license = root.querySelector('[data-field="license"]')
  const kept = { license: [...license.childNodes] }

  const area = (current, placeholder, className) => {
    const input = el('textarea', { rows: 1, value: current || '', placeholder, className: `edit ${className}` })
    input.addEventListener('input', () => grow(input))
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault()
        done(true)
      } else if (event.key === 'Escape') done(false)
    })
    return input
  }
  const titleField = area(picture.title ?? title.textContent, 'Titel', 'title')
  const captionField = area(picture.caption ?? caption.textContent, 'Beschreibung', 'caption')
  const select = el('select', { className: 'edit' }, ...licenses.map(([key, label]) => el('option', { value: key, textContent: label })))
  const before = picture.license || 'all_rights'
  select.value = before

  title.replaceWith(titleField)
  caption.replaceWith(captionField)
  license.replaceChildren(select)
  const ok = el('button', { type: 'button', className: 'button', textContent: 'Speichern' })
  const cancel = el('button', { type: 'button', className: 'button button--ghost', textContent: 'Abbrechen' })
  ok.addEventListener('click', () => done(true))
  cancel.addEventListener('click', () => done(false))
  owner.replaceChildren(ok, cancel)
  ;[titleField, captionField].forEach(grow)
  titleField.focus()

  // "Abbrechen" while nothing is changed, "Verwerfen" once something is.
  const start = [titleField.value, captionField.value]
  const touched = () => titleField.value !== start[0] || captionField.value !== start[1] || select.value !== before
  const relabel = () => { cancel.textContent = touched() ? 'Verwerfen' : 'Abbrechen' }
  ;[titleField, captionField].forEach((field) => field.addEventListener('input', relabel))
  select.addEventListener('change', relabel)

  const controls = [ok, cancel, titleField, captionField, select]
  let busy = false
  const lock = (on) => {
    controls.forEach((c) => (c.disabled = on))
    ok.setAttribute('aria-busy', String(on))
  }

  async function done(saveIt) {
    if (busy) return
    if (saveIt) {
      const changes = {}
      if (titleField.value.trim() !== (picture.title ?? '')) changes.title = titleField.value
      if (captionField.value.trim() !== (picture.caption ?? '')) changes.caption = captionField.value
      if (select.value !== before) changes.license = select.value
      if (Object.keys(changes).length) {
        busy = true
        say('')
        lock(true)
        try {
          await call('PATCH', `/photos/pictures/${ID}`, changes)
        } catch (error) {
          busy = false
          lock(false)
          return say(error.message)
        }
        busy = false
        picture = { ...picture, ...changes, ...(changes.title !== undefined && { title: changes.title.trim() }), ...(changes.caption !== undefined && { caption: changes.caption.trim() }) }
        put(picture)
      }
    }
    titleField.replaceWith(title)
    captionField.replaceWith(caption)
    license.replaceChildren(...kept.license)
    window.applyPicture(picture)
    owner.replaceChildren(...buttons)
    side.classList.remove('editing')
    editing = false
  }
}

/** The picture is gone from this browser's lists at once and the page leads on; the Worker is told by the next page (removals.js, store.js). */
function remove() {
  ask('Foto löschen?', 'Ja, löschen', 'Nein', { destructive: true }).then((yes) => {
    if (!yes) return
    takeOut(ID, mineHandle())
    location.href = `/~/${mineHandle()}/`
  })
}

owner.querySelector('[data-act="edit"]').addEventListener('click', edit)
owner.querySelector('[data-act="remove"]').addEventListener('click', remove)
verify()

// The picture opens large on a click.
const shown = document.querySelector('.frame img')
if (shown) shown.addEventListener('click', () => enlarge(shown.currentSrc || shown.src))
