// What the scripts of the pages have in common: making elements, the dialog of a question, calls to the Worker (/api) with the sign-in of the person.

export const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children.filter((c) => c !== null && c !== undefined))
  return node
}

/** A question with two answers; resolves to true for the first. The big button says yes, the quiet one below it says no; `destructive` makes the big one red (removing something). */
export function ask(text, yes = 'Ja', no = 'Nein', { destructive = false } = {}) {
  return new Promise((resolve) => {
    const ok = el('button', { type: 'submit', value: 'ok', textContent: yes })
    const cancel = el('button', { type: 'submit', value: 'cancel', textContent: no })
    const form = el('form', { method: 'dialog' }, el('p', { textContent: text }), el('div', { className: destructive ? 'dialog-actions destructive' : 'dialog-actions' }, cancel, ok))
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

/** Calls to the Worker as the signed-in person: a token that has run out is renewed once by the service, then the call is repeated. */
export function worker(apiBase, idBase) {
  const renew = async () => {
    try {
      return (await fetch(`${idBase}/session`, { credentials: 'include' })).ok
    } catch {
      return false
    }
  }
  const call = async (method, path, body, retried = false) => {
    const response = await fetch(apiBase + path, { method, credentials: 'same-origin', headers: body === undefined ? {} : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
    if (response.status === 401 && !retried && (await renew())) return call(method, path, body, true)
    const data = await response.json().catch(() => null)
    if (!response.ok) throw Object.assign(new Error(data?.error || `Fehler ${response.status}`), { status: response.status })
    return data
  }
  return call
}

/** The signed-in person, or null. */
export const whoAmI = (idBase) => fetch(`${idBase}/session`, { credentials: 'include' }).then((r) => (r.ok ? r.json() : null)).catch(() => null)

/** A text field that grows with its text. */
export const grow = (area) => {
  area.style.height = 'auto'
  area.style.height = `${area.scrollHeight}px`
}

/** A picture shown large over the page; a click or Escape closes it. */
export function enlarge(src) {
  const image = el('img', { src, alt: '' })
  const dialog = el('dialog', { className: 'lightbox' }, image)
  dialog.addEventListener('click', () => dialog.close())
  dialog.addEventListener('close', () => dialog.remove())
  document.body.append(dialog)
  dialog.showModal()
}
