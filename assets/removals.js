// Sends the removals that this browser has made but not yet passed on (store.js): the page does not wait for the Worker, the next page that loads does it.
// A picture that is already gone counts as done; a refusal ends the entry (the picture shows again); no connection or no sign-in keeps it for the next time.
import { worker } from './ui.js'
import { removed, markSent, forget } from './store.js'

const account = document.querySelector('nav.account[data-id]')
const pending = Object.keys(removed()).filter((id) => !removed()[id].sent)

if (account && pending.length) {
  const call = worker('/api', account.dataset.id)
  for (const id of pending) {
    try {
      await call('DELETE', `/photos/pictures/${id}`)
      markSent(id)
    } catch (error) {
      if (error.status === 404) markSent(id)
      else if (error.status && error.status < 500 && ![401, 408, 429].includes(error.status)) forget(id)
    }
  }
}
