// "Meine Fotos": the pictures a person uploaded through an upload link (and took over by signing in): change and remove them.
// Talks to /api/photos/* (the Worker).
const root = document.getElementById('mine')
const { id: ID, files: FILES, api: API } = root.dataset
const KEY = 'photos-batch'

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

// --- the page ---
let state = { pictures: [] }
const status = el('p', { className: 'status', role: 'status' })
const say = (text, error = false) => {
  status.textContent = text
  status.classList.toggle('error', error)
}
const grow = (area) => {
  area.style.height = 'auto'
  area.style.height = `${area.scrollHeight}px`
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
      remove.classList.add('confirm')
      timer = setTimeout(() => {
        remove.textContent = 'Löschen'
        remove.classList.remove('confirm')
        timer = undefined
      }, 4000)
      return
    }
    clearTimeout(timer)
    // The card goes at once; the removal takes a moment on the server. If it fails, the card comes back.
    const at = state.pictures.findIndex((p) => p.id === picture.id)
    state.pictures = state.pictures.filter((p) => p.id !== picture.id)
    render()
    try {
      await api('DELETE', `/photos/pictures/${picture.id}`)
    } catch (error) {
      // 404: the picture is gone already, which is what was asked for
      if (error.status === 404) return
      state.pictures.splice(Math.min(at, state.pictures.length), 0, picture)
      render()
      say(error.message, true)
    }
  })
  return el(
    'li',
    { className: 'mine-card' },
    image,
    field('title', picture.title, 'Titel', (v) => patch({ title: v })),
    field('caption', picture.caption, 'Beschreibung', (v) => patch({ caption: v })),
    el('div', { className: 'mine-actions' }, el('span', { className: 'mine-album', textContent: picture.album || '' }), remove),
  )
}

function render() {
  root.replaceChildren(status, el('ul', { className: 'mine-grid' }, ...state.pictures.map(card)))
}

/** What this browser uploaded without an account becomes the person's. */
async function claim() {
  let batch
  try {
    batch = localStorage.getItem(KEY)
  } catch {
    return []
  }
  if (!batch) return []
  try {
    const { pictures } = await api('POST', '/photos/claim', { batch })
    localStorage.removeItem(KEY)
    return pictures || []
  } catch {
    // the pictures stay claimable
    return []
  }
}

async function start() {
  const me = await fetch(`${ID}/session`, { credentials: 'include' }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
  if (!me) return root.replaceChildren(el('a', { className: 'button', href: `${ID}/?return=${back()}`, textContent: 'Anmelden' }))
  if (!me.handle) return root.replaceChildren(el('a', { className: 'button', href: `${ID}/handle?return=${back()}`, textContent: 'Name wählen' }))
  try {
    const taken = await claim()
    state = await api('GET', '/photos/mine')
    // what was just taken over may not be listed yet: it is added here
    state.pictures = [...taken.filter((p) => !state.pictures.some((q) => q.id === p.id)), ...state.pictures]
    render()
  } catch (error) {
    root.replaceChildren(el('p', { className: 'status error', textContent: error.message }))
  }
}

start()
