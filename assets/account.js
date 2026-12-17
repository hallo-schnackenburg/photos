// Who is signed in: the sign-in service is asked (the cookie goes along) and the header shows "Anmelden", or the person's own page and "Abmelden".
// Without a script the page shows the link "Anmelden" and is otherwise the same for everybody. A person who is signed in also takes over the pictures
// this browser uploaded without an account (the secret of the upload, key `photos-batch`).
import { worker } from './ui.js'
import { save } from './store.js'

const nav = document.querySelector('.account')
const id = nav?.dataset.id || document.querySelector('[data-id]')?.dataset.id
const photos = nav?.dataset.photos || ''
const back = encodeURIComponent(location.href)
const link = (text, href) => Object.assign(document.createElement('a'), { textContent: text, href })

/** What was uploaded in this browser without an account becomes the person's; it stays claimable if this fails. */
async function claim(me) {
  let batch
  try {
    batch = localStorage.getItem('photos-batch')
  } catch {}
  if (!batch) return
  try {
    const call = worker('/api', id)
    await call('POST', '/photos/claim', { batch })
    localStorage.removeItem('photos-batch')
    save(me.handle, (await call('GET', '/photos/mine')).pictures)
  } catch {}
}

if (id) {
  fetch(`${id}/session`, { credentials: 'include' })
    .then((response) => (response.ok ? response.json() : null))
    .catch(() => null)
    .then((me) => {
      // the own pictures kept in this browser (see store.js) belong to one person
      try {
        if (!me?.handle || JSON.parse(localStorage.getItem('photos-mine'))?.handle !== me.handle) localStorage.removeItem('photos-mine')
      } catch {}
      if (me?.handle && !photos) claim(me)
      if (!nav) return
      if (!me) return nav.replaceChildren(link('Anmelden', `${id}/?return=${back}`))
      if (!me.handle || !me.name) return nav.replaceChildren(link('Name wählen', `${id}/handle?return=${back}`))
      const out = Object.assign(document.createElement('button'), { textContent: 'Abmelden', type: 'button' })
      out.addEventListener('click', () => (localStorage.removeItem('photos-mine'), fetch(`${id}/logout`, { method: 'POST', credentials: 'include' }).finally(() => location.reload())))
      const here = location.pathname.startsWith(`/~/${me.handle}/`)
      nav.replaceChildren(...(here ? [out] : [link('Meine Fotos', `${photos}/~/${me.handle}/`), out]))
    })
}
