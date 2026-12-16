// Who is signed in: the sign-in service is asked (the cookie goes along) and the header shows "Anmelden", or the person's own page and "Abmelden".
// Without a script the page shows the link "Anmelden" and is otherwise the same for everybody.
const nav = document.querySelector('.account')
if (nav) {
  const id = nav.dataset.id
  const photos = nav.dataset.photos || ''
  const back = encodeURIComponent(location.href)
  const link = (text, href) => Object.assign(document.createElement('a'), { textContent: text, href })
  fetch(`${id}/session`, { credentials: 'include' })
    .then((response) => (response.ok ? response.json() : null))
    .catch(() => null)
    .then((me) => {
      if (!me) return nav.replaceChildren(link('Anmelden', `${id}/?return=${back}`))
      if (!me.handle) return nav.replaceChildren(link('Name wählen', `${id}/handle?return=${back}`))
      const out = Object.assign(document.createElement('button'), { textContent: 'Abmelden', type: 'button' })
      out.addEventListener('click', () => fetch(`${id}/logout`, { method: 'POST', credentials: 'include' }).finally(() => location.reload()))
      const here = location.pathname.startsWith('/mein/')
      nav.replaceChildren(...(here ? [out] : [link('Meine Fotos', `${photos}/mein/`), out]))
    })
}
