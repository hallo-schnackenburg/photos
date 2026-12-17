// The page of a person: the pictures that are built into the page. For the person who is signed in, the pictures that are not built yet are added at
// the top: from this browser's own store at once (store.js), corrected with the Worker afterwards. They open large in place of a page of their own.
import { el, worker, whoAmI, enlarge } from './ui.js'
import { load, save, removed } from './store.js'

const root = document.getElementById('person')
const { handle: HANDLE, id: ID, files: FILES, api: API } = root.dataset
const rows = root.querySelector('ul.rows')
const subtitle = document.querySelector('.subtitle[data-count]')
const built = Number(subtitle?.dataset.count || 0)

const tile = (picture) => {
  const image = el('img', { src: `${FILES}/${picture.preview}`, alt: picture.alt || '', loading: 'lazy' })
  image.addEventListener('click', () => enlarge(`${FILES}/${picture.web ?? picture.preview}`))
  const ratio = picture.width && picture.height ? (picture.width / picture.height).toFixed(4) : '1.5'
  const item = el('li', { style: `--r: ${ratio}` }, image)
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
