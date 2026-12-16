// "Meine Fotos": the stream of the pictures a person uploaded through an upload link (and took over by signing in). A picture opens its page,
// where it is changed or removed. Talks to /api/photos/* (the Worker).
import { el, worker, whoAmI } from './ui.js'
import { save } from './store.js'

const root = document.getElementById('mine')
const { id: ID, files: FILES, api: API } = root.dataset
const KEY = 'photos-batch'
const COUNT = 'photos-mine-count'
const call = worker(API, ID)
const back = () => encodeURIComponent(location.href)

/** Where the page of each picture is (built with the site: a picture that was added a moment ago has none yet). */
const pages = () => fetch('/photos.json').then((r) => (r.ok ? r.json() : {})).catch(() => ({}))

function render(pictures, where) {
  if (pictures.length === 0) return root.replaceChildren(el('p', { className: 'subtitle', textContent: 'Noch keine Fotos.' }))
  const rows = el('ul', { className: 'rows' })
  for (const picture of pictures) {
    const image = el('img', { src: `${FILES}/${picture.preview}`, alt: picture.alt || '', loading: 'lazy' })
    const ratio = picture.width && picture.height ? (picture.width / picture.height).toFixed(4) : '1.5'
    const link = where[picture.id] ? el('a', { href: where[picture.id] }, image) : image
    rows.append(el('li', { style: `--r: ${ratio}` }, link))
  }
  try {
    localStorage.setItem(COUNT, String(pictures.length))
  } catch {}
  const count = pictures.length === 1 ? '1 Foto' : `${pictures.length} Fotos`
  root.replaceChildren(el('p', { className: 'subtitle', textContent: count }), rows)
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
    const { pictures } = await call('POST', '/photos/claim', { batch })
    localStorage.removeItem(KEY)
    return pictures || []
  } catch {
    // the pictures stay claimable
    return []
  }
}

/** Empty tiles in place of the pictures while the list is on its way (as many as there were the last time). */
function skeleton() {
  let n = 6
  try {
    n = Math.min(Number(localStorage.getItem(COUNT)) || 6, 12)
  } catch {}
  const ratios = ['1.5', '0.6667', '1.5', '1.0', '1.6667', '1.5']
  root.replaceChildren(el('p', { className: 'subtitle' }, el('span', { className: 'line' })), el('ul', { className: 'rows' }, ...Array.from({ length: n }, (_, i) => el('li', { style: `--r: ${ratios[i % ratios.length]}` }, el('div', { className: 'ghost' })))))
}

async function start() {
  skeleton()
  const me = await whoAmI(ID)
  if (!me) return root.replaceChildren(el('a', { className: 'button', href: `${ID}/?return=${back()}`, textContent: 'Anmelden' }))
  if (!me.handle) return root.replaceChildren(el('a', { className: 'button', href: `${ID}/handle?return=${back()}`, textContent: 'Name wählen' }))
  try {
    const [taken, where] = [await claim(), await pages()]
    const state = await call('GET', '/photos/mine')
    // what was just taken over may not be listed yet: it is added here
    const pictures = [...taken.filter((p) => !state.pictures.some((q) => q.id === p.id)), ...state.pictures]
    save(me.handle, pictures)
    render(pictures, where)
  } catch (error) {
    root.replaceChildren(el('p', { className: 'status error', textContent: error.message }))
  }
}

start()
