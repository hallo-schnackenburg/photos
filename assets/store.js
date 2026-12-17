// The pictures of the signed-in person, kept in this browser (key `photos-mine`) so that the page of a picture can show the owner's view at once:
// { handle, pictures: { <id>: { id, title, caption, alt, license, album, preview, ... } } }. The Worker stays the truth; it is asked afterwards.
const KEY = 'photos-mine'

export function load() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || null
  } catch {
    return null
  }
}

const write = (handle, pictures) => {
  try {
    localStorage.setItem(KEY, JSON.stringify({ handle, pictures }))
  } catch {}
}

/** Replaces everything with the list the Worker gave. */
export const save = (handle, list) => write(handle, Object.fromEntries(list.map((p) => [p.id, p])))

/** One picture, after it was changed. */
export function put(picture) {
  const store = load()
  write(store?.handle, { ...store?.pictures, [picture.id]: picture })
}

export function drop(id) {
  const store = load()
  if (!store) return
  const { [id]: _gone, ...rest } = store.pictures || {}
  write(store.handle, rest)
}

export const clear = () => {
  try {
    localStorage.removeItem(KEY)
  } catch {}
}

// The pictures this person took out (key `photos-removed`: { <id>: { album, handle, sent? } }): gone.js hides them on the built pages until a build without
// them is out, removals.js passes them on to the Worker (`sent` once that is done).
const GONE = 'photos-removed'

export function removed() {
  try {
    return JSON.parse(localStorage.getItem(GONE)) || {}
  } catch {
    return {}
  }
}

const writeRemoved = (value) => {
  try {
    if (Object.keys(value).length) localStorage.setItem(GONE, JSON.stringify(value))
    else localStorage.removeItem(GONE)
  } catch {}
}

/** The person takes a picture out: it is gone from this browser's lists at once; the Worker is told by the next page (removals.js). */
export function takeOut(id, handle) {
  writeRemoved({ ...removed(), [id]: { album: load()?.pictures?.[id]?.album, handle } })
  drop(id)
}

export function markSent(id) {
  const all = removed()
  if (all[id]) writeRemoved({ ...all, [id]: { ...all[id], sent: true } })
}

export function forget(id) {
  const { [id]: _gone, ...rest } = removed()
  writeRemoved(rest)
}
