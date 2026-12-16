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
