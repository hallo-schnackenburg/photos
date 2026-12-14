// The page of an upload link: anybody who has the link adds pictures to the album, without an account. The link is /hochladen/#<token>;
// the token stays in the fragment, so it never goes to a server by itself. Talks to /api/photos/album/* (the Worker) and to the bucket.
const root = document.getElementById('upload')
const { id: ID, api: API } = root.dataset
const MAX_BYTES = 40 * 1024 * 1024
const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
const BATCH = 20
const TOKEN = decodeURIComponent(location.hash.slice(1))
const KEY = 'photos-batch'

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

async function api(path, body) {
  const response = await fetch(API + path, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: TOKEN, ...body }) })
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
  const plan = await api('/photos/album/files', { files: uploads.map((u) => ({ path: u.path, mime: u.mime, bytes: u.blob.size })) })
  for (const [i, answer] of plan.files.entries()) {
    if (answer.conflict) throw new Error('Eine Datei ist im Speicher anders vorhanden.')
    if (answer.exists) continue
    const put = await fetch(answer.url, { method: 'PUT', headers: answer.headers, body: uploads[i].blob })
    if (!put.ok) throw new Error('Hochladen fehlgeschlagen.')
  }
}

// --- the page ---
const status = el('p', { className: 'status', role: 'status' })
const say = (text, error = false) => {
  status.textContent = text
  status.classList.toggle('error', error)
}
let done = 0
const total = el('p', { className: 'upload-count' })
const next = el('p', { className: 'upload-next' })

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
    for (let i = 0; i < made.length; i += BATCH) {
      await api('/photos/album/pictures', { batch: batch(), pictures: made.slice(i, i + BATCH) })
      done += Math.min(BATCH, made.length - i)
    }
  } catch (error) {
    failed.push(error.message)
  }
  total.textContent = done > 0 ? (done === 1 ? '1 Foto hochgeladen.' : `${done} Fotos hochgeladen.`) : ''
  say(failed.join(' '), failed.length > 0)
}

async function signedIn() {
  const me = await fetch(`${ID}/session`, { credentials: 'include' }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
  return !!me?.handle
}

async function start() {
  if (!TOKEN) return root.replaceChildren(el('p', { className: 'status error', textContent: 'Der Link ist unvollständig.' }))
  let album
  try {
    album = (await api('/photos/album/info', {})).album
  } catch (error) {
    return root.replaceChildren(el('p', { className: 'status error', textContent: error.status === 404 ? 'Der Link gilt nicht mehr.' : error.message }))
  }
  document.title = `${album.name} · Fotos hochladen`
  const input = el('input', { type: 'file', accept: Object.keys(TYPES).join(','), multiple: true })
  const drop = el('label', { className: 'drop', textContent: 'Fotos hierher ziehen oder wählen' }, input)
  input.addEventListener('change', () => upload(input.files).finally(() => (input.value = '')))
  for (const type of ['dragover', 'dragenter']) drop.addEventListener(type, (event) => (event.preventDefault(), drop.classList.add('over')))
  for (const type of ['dragleave', 'drop']) drop.addEventListener(type, () => drop.classList.remove('over'))
  drop.addEventListener('drop', (event) => {
    event.preventDefault()
    upload(event.dataTransfer.files)
  })
  root.replaceChildren(
    el('h1', { textContent: album.name }),
    el('p', { className: 'upload-note', textContent: 'Mit dem Hochladen bestätigst du, dass du die Rechte an den Fotos hast und der Veröffentlichung zustimmst.' }),
    drop,
    status,
    total,
    next,
  )
  if (!(await signedIn())) next.append(el('a', { href: `${ID}/?return=${encodeURIComponent(`${location.origin}/mein/`)}`, textContent: 'Als Meine Fotos speichern' }))
}

start()
