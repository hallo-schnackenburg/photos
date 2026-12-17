// Rows of pictures (ul.rows): sizes every picture with the justified layout (layout.js) for the width of its list, and again whenever that width changes.
// It runs before the first paint (a ResizeObserver reports before anything is drawn), so nothing moves afterwards. Without it the style alone lays them out.
const REM = () => Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
const pixels = (value, fallback) => {
  const number = Number.parseFloat(value)
  if (!Number.isFinite(number)) return fallback
  return String(value).trim().endsWith('rem') ? number * REM() : number
}

const lay = (list) => {
  const items = [...list.children].filter((li) => li.tagName === 'LI')
  const style = getComputedStyle(list)
  const width = Math.floor(list.getBoundingClientRect().width)
  if (items.length === 0 || width < 1) return
  const ratios = items.map((li) => Number.parseFloat(li.style.getPropertyValue('--r')))
  const target = pixels(style.getPropertyValue('--row-height'), 13 * REM())
  const gap = pixels(style.columnGap, 0)
  const { boxes } = justify(ratios, { width, target, gap })
  items.forEach((li, i) => {
    li.style.width = `${boxes[i].width}px`
    li.style.height = `${boxes[i].height}px`
  })
  list.dataset.justified = ''
}

const seen = new WeakMap()
const observer = new ResizeObserver((entries) => {
  for (const { target, contentRect } of entries) {
    const key = `${contentRect.width}:${target.children.length}:${getComputedStyle(target).getPropertyValue('--row-height')}`
    if (seen.get(target) === key) continue
    seen.set(target, key)
    lay(target)
  }
})
const watch = (node) => {
  if (node.nodeType !== 1) return
  for (const list of node.matches('.rows') ? [node] : node.querySelectorAll('.rows')) observer.observe(list)
}
watch(document.documentElement)
new MutationObserver((records) => records.forEach((r) => r.addedNodes.forEach(watch))).observe(document.documentElement, { childList: true, subtree: true })
