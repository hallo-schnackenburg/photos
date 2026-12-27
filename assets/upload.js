// The page of an upload link: anybody who has the link adds pictures to the album, without an account. The link is /hochladen/#<token>;
// the token stays in the fragment, so it never goes to a server by itself. Talks to /api/photos/album/* (the Worker) and to the bucket.
import { ask, enlarge } from './ui.js'
import { TYPES, prepare, retrying, storeFiles } from './uploader.js'

const root = document.getElementById('upload')
const { id: ID, api: API, files: FILES } = root.dataset
const BATCH = 20
// The pictures are entered in groups while the upload runs, so a broken connection loses only the last few.
const FLUSH = 5
const TOKEN = decodeURIComponent(location.hash.slice(1))
const KEY = 'photos-batch'
// How many pictures this browser had the last time: so the page can hold the room for them while it loads.
const COUNT = 'photos-count'

const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children.filter((c) => c !== null && c !== undefined))
  return node
}

/** The secret of this browser for what it uploads, so the pictures can be taken over later by signing in (the data only keeps a hash). */
function batch() {
  try {
    let value = localStorage.getItem(KEY)
    if (!/^[0-9a-f]{32}$/.test(value || '')) {
      value = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')
      localStorage.setItem(KEY, value)
    }
    return value
  } catch {
    return (window.__batch ||= [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join(''))
  }
}

/** The secret of this browser if it uploaded before (it is not made just to ask). */
function knownBatch() {
  try {
    const value = localStorage.getItem(KEY)
    return /^[0-9a-f]{32}$/.test(value || '') ? value : undefined
  } catch {
    return window.__batch
  }
}

async function api(path, body) {
  const response = await fetch(API + path, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: TOKEN, ...body }) })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw Object.assign(new Error(data?.error || `Fehler ${response.status}`), { status: response.status })
  return data
}

const store = (prepared) => storeFiles(prepared, (files) => api('/photos/album/files', { files }))

/** Asks whether the person has the rights; resolves to true on "Ok". */
function confirmRights() {
  return new Promise((resolve) => {
    const ok = el('button', { type: 'submit', value: 'ok', textContent: 'Ja, genau', autofocus: true })
    const cancel = el('button', { type: 'submit', value: 'cancel', textContent: 'Nein' })
    const form = el('form', { method: 'dialog' }, el('p', { textContent: 'Du hast die Rechte an den Fotos und stimmst der Veröffentlichung unter CC BY 4.0 (Namensnennung) zu?' }), el('div', { className: 'dialog-actions' }, cancel, ok))
    const dialog = el('dialog', { className: 'confirm' }, form)
    dialog.addEventListener('close', () => {
      resolve(dialog.returnValue === 'ok')
      dialog.remove()
    })
    document.body.append(dialog)
    dialog.showModal()
    ok.focus()
  })
}

/** Pictures go up only after the person has confirmed. */
async function chosen(files) {
  const list = [...files]
  if (list.length === 0) return
  if (await confirmRights()) await upload(list)
}

// --- the page ---
const status = el('p', { className: 'status', role: 'status' })
const say = (text, error = false) => {
  status.textContent = text
  status.classList.toggle('error', error)
}
// What was there before this visit, and what went up during it.
let earlier = 0
let done = 0
let canSignIn = false
let loaded = false
// The months (YYYY-MM) in which the pictures of this browser went up.
const months = new Set()
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
/** The month of a picture: ids are ULIDs, their first ten characters are the creation time. */
const monthOf = (id) => {
  const ms = [...String(id).slice(0, 10).toUpperCase()].reduce((sum, c) => sum * 32 + CROCKFORD.indexOf(c), 0)
  const date = new Date(ms)
  return Number.isFinite(ms) && ms > 0 ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}` : undefined
}
/** "Dezember 2026", "November, Dezember 2026", "Dezember 2025, Januar 2026". */
function monthsText() {
  const keys = [...months].sort()
  return keys
    .map((key, i) => {
      const [year, month] = key.split('-')
      return keys[i + 1]?.startsWith(`${year}-`) ? MONTHS[Number(month) - 1] : `${MONTHS[Number(month) - 1]} ${year}`
    })
    .join(', ')
}
const foot = el('p', { className: 'tiles-foot', hidden: true })
const grid = el('ul', { className: 'tiles' })
const signin = el('p', { className: 'upload-signin', hidden: true })
const remember = (n) => {
  try {
    localStorage.setItem(COUNT, String(n))
  } catch {}
}
const expected = () => {
  try {
    return Math.min(Number(localStorage.getItem(COUNT)) || 0, 12)
  } catch {
    return 0
  }
}
const refresh = () => {
  const n = earlier + done
  if (loaded) remember(n)
  foot.hidden = n === 0
  foot.textContent = [n === 1 ? '1 Foto' : `${n} Fotos`, monthsText()].filter(Boolean).join(' · ')
  signin.hidden = n === 0 || !canSignIn
}

/** The ULID-less case: pictures that went up now belong to the current month. */
const newest = () => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

/** Keeps the screen on while pictures go up: a phone that falls asleep stops the upload. */
async function keepAwake() {
  try {
    return await navigator.wakeLock?.request('screen')
  } catch {
    return undefined
  }
}
const leaving = (event) => event.preventDefault()

/** A picture in large, on the dark ground; a click or Escape closes it. */
/** A tile whose picture is entered: it opens large on a click, and the (x) takes the picture out again (after a question). */
function settle(tile, { id, source, later }) {
  tile.classList.remove('pending')
  tile.dataset.id = id
  const image = tile.querySelector('img')
  image.addEventListener('click', () => enlarge(source()))
  const button = el('button', { type: 'button', className: 'remove', textContent: '×', title: 'Entfernen', ariaLabel: 'Entfernen' })
  button.addEventListener('click', async () => {
    if (!(await ask('Foto entfernen?', 'Ja, entfernen', 'Nein', { destructive: true }))) return
    tile.classList.add('pending')
    try {
      await api('/photos/album/remove', { batch: knownBatch(), id })
    } catch (error) {
      if (error.status !== 404) {
        tile.classList.remove('pending')
        return say(error.message, true)
      }
    }
    tile.remove()
    if (later) done--
    else earlier--
    refresh()
  })
  tile.append(button)
}

/** Each picture is a tile: dimmed with a thin ring while it goes up, plain when it is entered. */
async function upload(files) {
  const queue = [...files]
  if (queue.length === 0) return
  const made = []
  const failed = []
  const lock = await keepAwake()
  window.addEventListener('beforeunload', leaving)
  say('')
  const flush = async () => {
    while (made.length > 0) {
      const group = made.splice(0, BATCH)
      try {
        const { ids } = await retrying(() => api('/photos/album/pictures', { batch: batch(), pictures: group.map(({ file }) => ({ file })) }))
        done += group.length
        months.add(newest())
        for (const [i, { tile, original }] of group.entries()) {
          let url
          settle(tile, { id: ids[i], later: true, source: () => (url ||= URL.createObjectURL(original)) })
        }
        refresh()
      } catch (error) {
        failed.push(error.message)
        for (const { tile } of group) tile.remove()
      }
    }
  }
  // Whose folder the files go into must be known first: the Worker refuses a file of the shared folder from somebody who is signed in.
  await SESSION
  for (const file of queue) {
    const tile = el('li', { className: 'tile pending' })
    grid.prepend(tile)
    try {
      const prepared = await prepare(file, OWNER)
      const url = URL.createObjectURL(prepared.thumb)
      tile.append(el('img', { src: url, alt: '', onload: () => URL.revokeObjectURL(url) }))
      await store(prepared)
      made.push({ file: prepared.entry, tile, original: file })
    } catch (error) {
      failed.push(error.message)
      tile.remove()
    }
    if (made.length >= FLUSH) await flush()
  }
  await flush()
  window.removeEventListener('beforeunload', leaving)
  await lock?.release().catch(() => {})
  say(failed.join(' '), failed.length > 0)
}

/** The person who is signed in, if somebody is: their pictures lie in their own folder. */
let OWNER

async function signedIn() {
  const me = await fetch(`${ID}/session`, { credentials: 'include' }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
  OWNER = me?.handle ? me.sub : undefined
  return !!me?.handle
}

/** Asked at once, beside the album: a picture can be chosen as soon as the page shows. */
const SESSION = signedIn()

async function start() {
  if (!TOKEN) return root.replaceChildren(el('p', { className: 'status error', textContent: 'Der Link ist unvollständig.' }))
  let album
  try {
    album = (await api('/photos/album/info', {})).album
  } catch (error) {
    return root.replaceChildren(el('p', { className: 'status error', textContent: error.message }))
  }
  document.title = `${album.name} · Fotos hochladen`
  const input = el('input', { type: 'file', accept: Object.keys(TYPES).join(','), multiple: true })
  input.addEventListener('change', () => chosen(input.files).finally(() => (input.value = '')))
  // The whole page takes pictures that are dropped on it; there is no box to aim at.
  const hasFiles = (event) => [...(event.dataTransfer?.types ?? [])].includes('Files')
  document.addEventListener('dragover', (event) => {
    if (!hasFiles(event)) return
    event.preventDefault()
    document.body.classList.add('dropping')
  })
  document.addEventListener('dragleave', (event) => {
    if (!event.relatedTarget) document.body.classList.remove('dropping')
  })
  document.addEventListener('drop', (event) => {
    if (!hasFiles(event)) return
    event.preventDefault()
    document.body.classList.remove('dropping')
    chosen(event.dataTransfer.files)
  })
  root.replaceChildren(
    el('div', { className: 'page-head' }, el('span', { className: 'site-name', textContent: 'Schnackenburg Fotos' })),
    el('div', { className: 'page-title' }, el('h1', { textContent: album.name })),
    el('label', { className: 'button button--xl button--block add' }, 'Fotos hinzufügen', input),
    status,
    grid,
    foot,
    signin,
  )
  // Until the earlier pictures are known, empty tiles hold their room (as many as there were last time).
  const waiting = Array.from({ length: expected() || (knownBatch() ? 3 : 0) }, () => el('li', { className: 'tile pending' }))
  grid.append(...waiting)
  const before = await api('/photos/album/mine', { batch: knownBatch() }).then((r) => r.pictures).catch(() => [])
  for (const tile of waiting) tile.remove()
  for (const picture of before) {
    const month = monthOf(picture.id)
    if (month) months.add(month)
  }
  for (const picture of before) {
    if (!picture.preview) continue
    const tile = el('li', { className: 'tile' }, el('img', { src: `${FILES}/${picture.preview}`, alt: '', loading: 'lazy' }))
    grid.append(tile)
    settle(tile, { id: picture.id, source: () => `${FILES}/${picture.web ?? picture.preview}` })
  }
  earlier = before.length
  loaded = true
  canSignIn = !(await SESSION)
  signin.append(el('a', { className: 'button button--outline', href: `${ID}/?return=${encodeURIComponent(`${location.origin}/`)}`, textContent: 'Anmelden und diese Fotos als meine Fotos speichern' }))
  refresh()
}

start()
