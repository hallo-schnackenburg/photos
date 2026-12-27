// The page of a person: the pictures that are built into the page. For the person who is signed in, the pictures that are not built yet are added at
// the top: from this browser's own store at once (store.js), corrected with the Worker afterwards. They open large in place of a page of their own.
import { el, ask, grow, worker, whoAmI } from './ui.js'
import { TYPES, prepare, retrying, sha256, storeFiles } from './uploader.js'
import { load, save, put, removed } from './store.js'

const root = document.getElementById('person')
const { handle: HANDLE, name: NAME, id: ID, files: FILES, api: API } = root.dataset
// The page of a picture names this page by its person, not by the handle (photo.js): it is where the person came from.
try {
  sessionStorage.setItem(`photos-person:${HANDLE}`, NAME)
} catch {}
const rows = root.querySelector('ul.rows')
const subtitle = document.querySelector('.subtitle[data-count]')
const built = Number(subtitle?.dataset.count || 0)

const tile = (picture) => {
  const image = el('img', { src: `${FILES}/${picture.preview}`, alt: picture.alt || '', loading: 'lazy' })
  const ratio = picture.width && picture.height ? (picture.width / picture.height).toFixed(4) : '1.5'
  const link = el('a', { href: `/foto/#${picture.id}` }, image)
  // The page of the picture steps through the pictures in this order.
  link.addEventListener('click', () => {
    try {
      sessionStorage.setItem('photos-pending-order', JSON.stringify([...rows.querySelectorAll('li[data-added]')].map((item) => item.dataset.id)))
    } catch {}
  })
  const item = el('li', { style: `--r: ${ratio}` }, link)
  item.dataset.id = picture.id
  item.dataset.added = ''
  return item
}

/** Makes the pictures that are not built yet at the top match the list (the newest first); the built ones stay as they are. */
function show(pictures) {
  const known = new Set([...rows.querySelectorAll('li:not([data-added])')].map((item) => item.dataset.id))
  const have = new Map([...rows.querySelectorAll('li[data-added]')].map((item) => [item.dataset.id, item]))
  const gone = removed()
  const wanted = pictures.filter((p) => p.preview && !known.has(p.id) && !gone[p.id]).sort((a, b) => b.id.localeCompare(a.id))
  const items = wanted.map((p) => have.get(p.id) ?? tile(p))
  for (const [id, item] of have) if (!wanted.some((p) => p.id === id)) item.remove()
  if (items.length) rows.prepend(...items)
  if (subtitle) {
    const n = built + items.length
    subtitle.textContent = n === 1 ? '1 Foto' : `${n} Fotos`
  }
}

const stored = load()
if (stored?.handle === HANDLE) show(Object.values(stored.pictures || {}))

whoAmI(ID).then(async (me) => {
  if (me?.handle !== HANDLE) return show([])
  try {
    const { pictures } = await worker(API, ID)('GET', '/photos/mine')
    save(me.handle, pictures)
    show(pictures)
  } catch {}
})

// --- new pictures: only on the own page ---
const BATCH = 5
const call = worker(API, ID)

/** The path of the file in the bucket that shows a picture best at a size: a small version if there is one, else the picture itself. */
const pathOf = (uploads, kind) => (uploads.find((u) => u.path.includes(`/${kind}-`)) ?? uploads[0]).path

/** Keeps the screen on while pictures go up: a phone that falls asleep stops the upload. */
const keepAwake = async () => {
  try {
    return await navigator.wakeLock?.request('screen')
  } catch {
    return undefined
  }
}

/** The account id of the person whose page this is, once it is known that they are signed in here. */
let OWNER

async function compose(files) {
  document.querySelector('.compose')?.remove()
  const items = []
  const problems = []
  // Every picture goes up once: what is among the person's pictures already (or twice in this lot) is left out.
  const had = new Set(Object.values(load()?.pictures || {}).map((p) => p.sha256).filter(Boolean))
  // Reading large files takes a moment: the button shows that it works (STYLE.md, "Warten").
  const add = document.querySelector('.title-actions .add')
  add?.setAttribute('aria-busy', 'true')
  try {
    for (const file of files) {
      const ok = TYPES[file.type] || /\.(jpe?g|png|webp)$/i.test(file.name)
      if (!ok) {
        problems.push(`„${file.name}“: nur JPEG, PNG und WebP.`)
        continue
      }
      const sha = await sha256(file)
      if (had.has(sha)) problems.push(`„${file.name}“: schon hochgeladen.`)
      else items.push({ file })
      had.add(sha)
    }
  } finally {
    add?.removeAttribute('aria-busy')
  }
  const status = el('p', { className: 'status error', role: 'status', textContent: problems.join(' ') })
  if (items.length === 0) return document.querySelector('.page-title').after(el('div', { className: 'compose' }, status))
  const list = el('ul')
  for (const item of items) {
    const url = URL.createObjectURL(item.file)
    item.title = el('input', { className: 'field', type: 'text', placeholder: 'Titel', maxLength: 120, autocomplete: 'off' })
    item.caption = el('textarea', { className: 'field', placeholder: 'Beschreibung', rows: 1, maxLength: 2000 })
    item.caption.addEventListener('input', () => grow(item.caption))
    item.remove = el('button', { type: 'button', className: 'remove', textContent: '×', title: 'Entfernen', ariaLabel: 'Entfernen' })
    item.node = el('li', {}, el('img', { src: url, alt: '', onload: () => URL.revokeObjectURL(url) }), el('div', { className: 'fields' }, item.title, item.caption), item.remove)
    item.remove.addEventListener('click', () => {
      items.splice(items.indexOf(item), 1)
      item.node.remove()
      if (items.length === 0) panel.remove()
    })
    list.append(item.node)
  }
  const cancel = el('button', { type: 'button', className: 'button button--outline', textContent: 'Abbrechen' })
  const send = el('button', { type: 'submit', className: 'button', textContent: items.length === 1 ? 'Foto hochladen' : `${items.length} Fotos hochladen` })
  const bar = el('progress', { className: 'bar', max: 1, value: 0, hidden: true })
  const panel = el('form', { className: 'compose' }, list, bar, status, el('div', { className: 'actions' }, cancel, send))
  cancel.addEventListener('click', () => panel.remove())
  panel.addEventListener('submit', async (event) => {
    event.preventDefault()
    if (!(await ask('Du hast die Rechte an den Fotos und stimmst der Veröffentlichung unter CC BY 4.0 (Namensnennung) zu?', 'Ja, genau', 'Nein'))) return
    panel.querySelectorAll('input, textarea, button').forEach((control) => (control.disabled = true))
    const lock = await keepAwake()
    const leaving = (e) => e.preventDefault()
    window.addEventListener('beforeunload', leaving)
    const failed = []
    const made = []
    const flush = async () => {
      const group = made.splice(0, made.length)
      if (group.length === 0) return
      try {
        const { ids } = await retrying(() => call('POST', '/photos/pictures', { pictures: group.map(({ item, prepared }) => ({ title: item.title.value, caption: item.caption.value, file: prepared.entry })) }))
        group.forEach(({ item, prepared }, i) => {
          advance()
          const { entry, uploads } = prepared
          put({ id: ids[i], sha256: entry.sha256, title: item.title.value.trim() || entry.original_name.replace(/\.[^.]+$/, ''), caption: item.caption.value.trim() || undefined, license: 'cc_by', preview: pathOf(uploads, 'preview'), web: pathOf(uploads, 'web'), width: entry.width, height: entry.height })
          item.node.remove()
          items.splice(items.indexOf(item), 1)
        })
        show(Object.values(load()?.pictures || {}))
      } catch (error) {
        for (const { item } of group) item.node.classList.remove('pending')
        failed.push(error.message)
      }
    }
    const total = items.length
    let position = 0
    // Two steps per picture: its files are up, its entry is made.
    let steps = 0
    const advance = () => (bar.value = ++steps / (total * 2))
    bar.hidden = false
    bar.value = 0
    if (!load()) save(HANDLE, [])
    for (const item of [...items]) {
      item.node.classList.add('pending')
      status.className = 'status'
      status.textContent = total > 1 ? `${++position} von ${total}` : ''
      try {
        const prepared = await prepare(item.file, OWNER)
        await storeFiles(prepared, (files) => call('POST', '/photos/files', { files }))
        advance()
        made.push({ item, prepared })
      } catch (error) {
        item.node.classList.remove('pending')
        failed.push(error.message)
      }
      if (made.length >= BATCH) await flush()
    }
    await flush()
    window.removeEventListener('beforeunload', leaving)
    await lock?.release().catch(() => {})
    bar.hidden = true
    status.textContent = failed.join(' ')
    status.className = failed.length > 0 ? 'status error' : 'status'
    panel.querySelectorAll('input, textarea, button').forEach((control) => (control.disabled = false))
    if (items.length === 0) panel.remove()
  })
  document.querySelector('.page-title').after(panel)
  items[0].title.focus()
}

whoAmI(ID).then((me) => {
  const slot = document.querySelector('.title-actions')
  if (!slot || me?.handle !== HANDLE) return
  OWNER = me.sub
  const input = el('input', { type: 'file', accept: Object.keys(TYPES).join(','), multiple: true, hidden: true })
  input.addEventListener('change', () => {
    compose([...input.files])
    input.value = ''
  })
  slot.append(el('label', { className: 'chip chip--accent add' }, 'Fotos hinzufügen', input))
  // Pictures dropped anywhere on the page.
  const hasFiles = (event) => [...(event.dataTransfer?.types ?? [])].includes('Files')
  document.addEventListener('dragover', (event) => hasFiles(event) && event.preventDefault())
  document.addEventListener('drop', (event) => {
    if (!hasFiles(event)) return
    event.preventDefault()
    compose([...event.dataTransfer.files])
  })
})
