// What the pages that upload pictures have in common: the browser reads a picture, makes the small versions and puts the files into the bucket
// by signed URLs that the Worker gives. What happens afterwards (which entries are made) is up to the page.
export const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
export const MAX_BYTES = 40 * 1024 * 1024
const RETRIES = 3

// --- what the browser can do with a picture before it goes up: hash it, make the small versions ---
const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('')
export const sha256 = async (blob) => hex(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))
// The files of a person who is signed in lie in their own folder (theirs alone, so they can delete them at once); without a person in the shared one.
const dir = (sha, owner) => (owner ? `files/${owner}/${sha}` : `files/${sha.slice(0, 2)}/${sha.slice(2, 4)}/${sha}`)

async function scaled(bitmap, longest) {
  const factor = Math.min(1, longest / Math.max(bitmap.width, bitmap.height))
  const width = Math.max(1, Math.round(bitmap.width * factor))
  const height = Math.max(1, Math.round(bitmap.height * factor))
  // Halved again and again, the wanted size last: a browser that shrinks a picture to a fifth in one go leaves out most of its pixels, and lines get steps.
  let canvas = bitmap
  for (let w = bitmap.width, h = bitmap.height, last = false; !last;) {
    last = w <= width * 2 || h <= height * 2
    ;[w, h] = last ? [width, height] : [Math.ceil(w / 2), Math.ceil(h / 2)]
    const next = Object.assign(document.createElement('canvas'), { width: w, height: h })
    const context = next.getContext('2d')
    context.imageSmoothingQuality = 'high'
    context.drawImage(canvas, 0, 0, w, h)
    canvas = next
  }
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
  return { blob, width, height }
}

/** The type of a file: as the browser says, else by its name (some phones give no type). */
const typeOf = (file) => (TYPES[file.type] ? file.type : { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[file.name.split('.').pop().toLowerCase()] || file.type)

/** `owner`: the account id of the person who is signed in, if somebody is. */
export async function prepare(file, owner) {
  const mime = typeOf(file)
  const ext = TYPES[mime]
  if (!ext) throw new Error(`„${file.name}“: nur JPEG, PNG und WebP.`)
  if (file.size > MAX_BYTES) throw new Error(`„${file.name}“ ist größer als 40 MB.`)
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error(`„${file.name}“ lässt sich nicht lesen.`)
  })
  const sha = await sha256(file)
  const entry = { original_name: file.name, sha256: sha, mime, bytes: file.size, width: bitmap.width, height: bitmap.height, variants: [] }
  const uploads = [{ path: `${dir(sha, owner)}/original.${ext}`, blob: file, mime }]
  const longest = Math.max(bitmap.width, bitmap.height)
  for (const [kind, size] of [['preview', 400], ['web', 2000]]) {
    if (longest <= size) continue
    const small = await scaled(bitmap, size)
    const hash = await sha256(small.blob)
    entry.variants.push({ kind, sha256: hash, bytes: small.blob.size, width: small.width, height: small.height })
    uploads.push({ path: `${dir(sha, owner)}/${kind}-${size}.${hash.slice(0, 12)}.jpg`, blob: small.blob, mime: 'image/jpeg' })
  }
  bitmap.close?.()
  // What is shown below once the picture is up: the small version, else the picture itself.
  const thumb = (uploads.find((u) => u.path.includes('/preview-')) ?? uploads[0]).blob
  return { entry, uploads, thumb }
}

/** A step that fails on a weak connection is tried again, a little later each time. */
export async function retrying(step) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await step()
    } catch (error) {
      if (attempt >= RETRIES || (error.status && error.status < 500)) throw error
      await new Promise((resolve) => setTimeout(resolve, 1000 * attempt))
    }
  }
}

/** Puts the files of a prepared picture into the bucket; `plan` asks the Worker which of them are missing: (files) => Promise<{ files }>. */
export async function storeFiles({ uploads }, plan) {
  const answer = await retrying(() => plan(uploads.map((u) => ({ path: u.path, mime: u.mime, bytes: u.blob.size }))))
  await Promise.all(answer.files.map(async (file, i) => {
    if (file.conflict) throw new Error('Eine Datei ist im Speicher anders vorhanden.')
    if (file.exists) return
    await retrying(async () => {
      const put = await fetch(file.url, { method: 'PUT', headers: file.headers, body: uploads[i].blob })
      if (!put.ok) throw Object.assign(new Error('Hochladen fehlgeschlagen.'), { status: put.status })
    })
  }))
}
