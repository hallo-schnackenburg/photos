// The justified layout of the rows of pictures: pictures of one row have the same height, a row fills the width exactly. It is the method Flickr uses
// (flickr.github.io/justified-layout), written down here again: a row takes pictures until its height is within the tolerance of the wanted height; where the next
// picture makes it too low, the row keeps the picture or leaves it out, whichever is closer to the wanted height; the last row, which cannot be filled,
// has the height of the row above it and stands at the left.
//
//   justify(ratios, { width, target, gap, tolerance }) -> { boxes: [{ left, top, width, height, row }], height }
//
// `ratios` are width over height of the pictures; sizes are whole pixels, and a full row ends exactly at `width`. Works in the browser (rows.js) and in node (the tests).
const justify = (ratios, { width, target, gap = 0, tolerance = 0.25 }) => {
  const list = ratios.map((r) => (Number.isFinite(r) && r > 0 ? r : 1.5))
  const count = list.length
  const space = Math.max(1, Math.floor(width))
  const low = target * (1 - tolerance)
  const high = target * (1 + tolerance)
  // The height at which pictures from..to-1 fill the width.
  const fitted = (from, to) => {
    let sum = 0
    for (let i = from; i < to; i++) sum += list[i]
    return (space - gap * (to - from - 1)) / sum
  }

  const rows = []
  let from = 0
  while (from < count) {
    let chosen
    for (let to = from + 1; to <= count && !chosen; to++) {
      const height = fitted(from, to)
      if (height > high) continue
      if (height >= low || to - from === 1) chosen = { to, height }
      else {
        // Too low with this picture: with or without it, whichever is closer to the wanted height.
        const without = fitted(from, to - 1)
        chosen = Math.abs(without - target) < Math.abs(height - target) ? { to: to - 1, height: without } : { to, height }
      }
    }
    if (chosen) {
      rows.push({ from, to: chosen.to, height: chosen.height, full: true })
      from = chosen.to
    } else {
      // The last row cannot be filled: as high as the row above (or the wanted height), and never higher than what would fill it.
      const above = rows.length ? rows[rows.length - 1].height : target
      rows.push({ from, to: count, height: Math.min(above, fitted(from, count)), full: false })
      from = count
    }
  }

  const boxes = []
  let top = 0
  rows.forEach((row, index) => {
    const height = Math.max(1, Math.round(row.height))
    let exact = 0
    let edge = 0
    for (let i = row.from; i < row.to; i++) {
      exact += list[i] * row.height
      const next = Math.round(exact)
      const left = edge + (i > row.from ? gap * (i - row.from) : 0)
      boxes.push({ left, top, width: Math.max(1, next - edge), height, row: index })
      edge = next
    }
    top += height + gap
  })
  return { boxes, height: Math.max(0, top - gap) }
}

if (typeof module !== 'undefined') module.exports = { justify }
