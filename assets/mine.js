// "Meine Fotos": upload, the person's own pictures, change and remove them. Talks to /api/photos/* (the Worker) and to the bucket (signed URLs).
const root = document.getElementById('mine')
const { id: ID, files: FILES, api: API } = root.dataset
const MAX_BYTES = 40 * 1024 * 1024
const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
const BATCH = 20

const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children.filter((c) => c !== null && c !== undefined))
  return node
}
const back = () => encodeURIComponent(location.href)

// --- the API: a token that has run out is renewed once by the service, then the call is repeated ---
async function renew() {
  try {
    return (await fetch(`${ID}/session`, { credentials: 'include' })).ok
  } catch {
    return false
  }
}

async function api(method, path, body, retried = false) {
  const response = await fetch(API + path, { method, credentials: 'same-origin', headers: body === undefined ? {} : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  if (response.status === 401 && !retried && (await renew())) return api(method, path, body, true)
  const data = await response.json().catch(() => null)
  if (!response.ok) throw Object.assign(new Error(data?.error || `Fehler ${response.status}`), { status: response.status })
  return data
}

// --- what the browser can do with a picture before it goes up: hash it, make the small versions ---
const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('')
const sha256 = async (blob) => hex(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))
const dir = (sha) => `files/${sha.slice(0, 2)}/${sha.slice(2, 4)}/${sha}`

async function scaled(bitmap, longest) {
  const factor = Math.min(1, longest / Math.max(bitmap.width, bitmap.height))
  const width = Math.max(1, Math.round(bitmap.width * factor))
  const height = Math.max(1, Math.round(bitmap.height * factor))
  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  canvas.getContext('2d').drawImage(bitmap, 0, 0, width, height)
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
  return { blob, width, height }
}

async function prepare(file) {
  const ext = TYPES[file.type]
  if (!ext) throw new Error(`„${file.name}“: nur JPEG, PNG und WebP.`)
  if (file.size > MAX_BYTES) throw new Error(`„${file.name}“ ist größer als 40 MB.`)
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error(`„${file.name}“ lässt sich nicht lesen.`)
  })
  const sha = await sha256(file)
  const entry = { original_name: file.name, sha256: sha, mime: file.type, bytes: file.size, width: bitmap.width, height: bitmap.height, variants: [] }
  const uploads = [{ path: `${dir(sha)}/original.${ext}`, blob: file, mime: file.type }]
  const longest = Math.max(bitmap.width, bitmap.height)
  for (const [kind, size] of [['preview', 400], ['web', 2000]]) {
    if (longest <= size) continue
    const small = await scaled(bitmap, size)
    const hash = await sha256(small.blob)
    entry.variants.push({ kind, sha256: hash, bytes: small.blob.size, width: small.width, height: small.height })
    uploads.push({ path: `${dir(sha)}/${kind}-${size}.${hash.slice(0, 12)}.jpg`, blob: small.blob, mime: 'image/jpeg' })
  }
  bitmap.close?.()
  return { entry, uploads }
}

async function store({ uploads }) {
  const plan = await api('POST', '/photos/files', { files: uploads.map((u) => ({ path: u.path, mime: u.mime, bytes: u.blob.size })) })
  for (const [i, answer] of plan.files.entries()) {
    if (answer.conflict) throw new Error('Eine Datei ist im Speicher anders vorhanden.')
    if (answer.exists) continue
    const put = await fetch(answer.url, { method: 'PUT', headers: answer.headers, body: uploads[i].blob })
    if (!put.ok) throw new Error('Hochladen fehlgeschlagen.')
  }
}

// --- the page ---
let state = { albums: [], pictures: [] }
let target = ''
const status = el('p', { className: 'status', role: 'status' })
const say = (text, error = false) => {
  status.textContent = text
  status.classList.toggle('error', error)
}
const grow = (area) => {
  area.style.height = 'auto'
  area.style.height = `${area.scrollHeight}px`
}

function albumSelect(selected, onChange) {
  const select = el('select', {}, el('option', { value: '', textContent: 'Ohne Album' }), ...state.albums.map((a) => el('option', { value: a.id, textContent: a.name })))
  select.value = selected ?? ''
  select.addEventListener('change', () => onChange(select.value))
  return select
}

function card(picture) {
  const image = el('img', { src: `${FILES}/${picture.preview}`, alt: picture.alt || '', loading: 'lazy' })
  const field = (name, value, placeholder, save) => {
    const area = el('textarea', { rows: 1, value: value || '', placeholder })
    area.addEventListener('input', () => grow(area))
    area.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault()
        area.blur()
      }
    })
    area.addEventListener('change', async () => {
      try {
        await save(area.value)
        picture[name] = area.value
        say('')
      } catch (error) {
        area.value = picture[name] || ''
        say(error.message, true)
      }
      grow(area)
    })
    requestAnimationFrame(() => grow(area))
    return area
  }
  const patch = (data) => api('PATCH', `/photos/pictures/${picture.id}`, data)
  const remove = el('button', { type: 'button', textContent: 'Löschen', className: 'remove' })
  let timer
  remove.addEventListener('click', async () => {
    if (!timer) {
      remove.textContent = 'Ja, löschen'
      timer = setTimeout(() => {
        remove.textContent = 'Löschen'
        timer = undefined
      }, 4000)
      return
    }
    clearTimeout(timer)
    try {
      await api('DELETE', `/photos/pictures/${picture.id}`)
      state.pictures = state.pictures.filter((p) => p.id !== picture.id)
      render()
    } catch (error) {
      say(error.message, true)
    }
  })
  const album = albumSelect(picture.album, async (value) => {
    try {
      await patch({ album: value || null })
      picture.album = value || null
      say('')
    } catch (error) {
      say(error.message, true)
    }
  })
  return el('li', { className: 'mine-card' }, image, field('title', picture.title, 'Titel', (v) => patch({ title: v })), field('caption', picture.caption, 'Beschreibung', (v) => patch({ caption: v })), el('div', { className: 'mine-actions' }, album, remove))
}

async function upload(files) {
  const queue = [...files]
  if (queue.length === 0) return
  const made = []
  const failed = []
  for (const [i, file] of queue.entries()) {
    say(`${i + 1} von ${queue.length}`)
    try {
      const prepared = await prepare(file)
      await store(prepared)
      made.push({ file: prepared.entry })
    } catch (error) {
      failed.push(error.message)
    }
  }
  try {
    for (let i = 0; i < made.length; i += BATCH) await api('POST', '/photos/pictures', { album: target || undefined, pictures: made.slice(i, i + BATCH) })
  } catch (error) {
    failed.push(error.message)
  }
  await load()
  say(failed.join(' '), failed.length > 0)
}

async function newAlbum() {
  const input = el('input', { type: 'text', placeholder: 'Albumname', required: true })
  const form = el('form', { className: 'new-album' }, input)
  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    try {
      const album = await api('POST', '/photos/albums', { name: input.value })
      target = album.id
      await load()
    } catch (error) {
      say(error.message, true)
    }
  })
  document.querySelector('.mine-bar').append(form)
  input.focus()
}

function render() {
  const drop = el('label', { className: 'drop', textContent: 'Fotos hierher ziehen oder wählen' })
  const input = el('input', { type: 'file', accept: Object.keys(TYPES).join(','), multiple: true })
  input.addEventListener('change', () => upload(input.files).finally(() => (input.value = '')))
  drop.append(input)
  for (const type of ['dragover', 'dragenter']) drop.addEventListener(type, (event) => (event.preventDefault(), drop.classList.add('over')))
  for (const type of ['dragleave', 'drop']) drop.addEventListener(type, () => drop.classList.remove('over'))
  drop.addEventListener('drop', (event) => {
    event.preventDefault()
    upload(event.dataTransfer.files)
  })
  const select = albumSelect(target, (value) => (target = value))
  const add = el('button', { type: 'button', textContent: '+' })
  add.addEventListener('click', newAlbum)
  root.replaceChildren(
    el('div', { className: 'mine-bar' }, select, add, drop),
    status,
    el('ul', { className: 'mine-grid' }, ...state.pictures.map(card)),
  )
}

async function load() {
  state = await api('GET', '/photos/mine')
  render()
}

async function start() {
  const me = await fetch(`${ID}/session`, { credentials: 'include' }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
  if (!me) return root.replaceChildren(el('a', { className: 'button', href: `${ID}/?return=${back()}`, textContent: 'Anmelden' }))
  if (!me.handle) return root.replaceChildren(el('a', { className: 'button', href: `${ID}/handle?return=${back()}`, textContent: 'Name wählen' }))
  try {
    await load()
  } catch (error) {
    root.replaceChildren(el('p', { className: 'status error', textContent: error.message }))
  }
}

start()
