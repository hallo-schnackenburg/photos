// The matrix for the rows of pictures: every combination of container width, wanted row height, gap and set of pictures has to give a sensible arrangement.
// Run with `node --test test/layout.test.mjs`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const { justify } = createRequire(import.meta.url)('../assets/layout.js')

const TOLERANCE = 0.25
const WIDTHS = [240, 320, 375, 430, 600, 768, 1024, 1440, 1920, 2560]
const TARGETS = [128, 208, 256]
const GAPS = [0, 4, 8]

// --- the sets of pictures (ratio = width over height) ---
const random = (seed) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
const SHAPES = [0.5, 0.667, 0.75, 1, 1.33, 1.5, 1.78]
const sets = {}
for (let n = 0; n <= 14; n++) {
  sets[`${n} landscape`] = Array(n).fill(1.5)
  sets[`${n} portrait`] = Array(n).fill(0.667)
  sets[`${n} square`] = Array(n).fill(1)
}
for (const n of [20, 33, 100]) sets[`${n} landscape`] = Array(n).fill(1.5)
sets['one portrait among landscapes'] = [1.5, 1.5, 1.5, 0.667, 1.5, 1.5, 1.5]
sets['one landscape among portraits'] = [0.667, 0.667, 1.5, 0.667, 0.667, 0.667]
sets['panoramas'] = [3, 4, 3.5, 1.5, 1.5, 4]
sets['one panorama'] = [4]
sets['two panoramas'] = [4, 3.2]
sets['very tall and very wide'] = [0.25, 6, 0.3, 5, 1.5, 0.4]
for (let seed = 1; seed <= 40; seed++) {
  const next = random(seed)
  const n = 1 + Math.floor(next() * 60)
  sets[`random ${seed}`] = Array.from({ length: n }, () => SHAPES[Math.floor(next() * SHAPES.length)])
}
for (let seed = 101; seed <= 110; seed++) {
  const next = random(seed)
  sets[`continuous ${seed}`] = Array.from({ length: 5 + Math.floor(next() * 40) }, () => +(0.4 + next() * 2).toFixed(3))
}
const uniform = (name) => /^\d+ (landscape|portrait|square)$/.test(name)
// Sets in which no picture is so extreme that a row of it alone may leave the tolerance.
const moderate = (name) => !/panorama|very tall/.test(name)

const matrix = []
for (const [name, ratios] of Object.entries(sets)) for (const width of WIDTHS) for (const target of TARGETS) for (const gap of GAPS) matrix.push({ name, ratios, width, target, gap })

const rowsOf = (boxes) => {
  const rows = []
  for (const box of boxes) (rows[box.row] ||= []).push(box)
  return rows
}
const where = ({ name, width, target, gap }) => `${name} @ ${width}px, row ${target}px, gap ${gap}px`

test(`${matrix.length} combinations of width, row height, gap and pictures`, async (t) => {
  await t.test('every picture is there once, in order, with a size', () => {
    for (const c of matrix) {
      const { boxes } = justify(c.ratios, c)
      assert.equal(boxes.length, c.ratios.length, where(c))
      for (const b of boxes) assert.ok(Number.isInteger(b.left) && Number.isInteger(b.top) && b.width >= 1 && b.height >= 1, where(c))
      let seen = -1
      for (const b of boxes) {
        assert.ok(b.row >= seen, `rows in order: ${where(c)}`)
        seen = b.row
      }
    }
  })

  await t.test('nothing leaves the container, and a full row ends exactly at its edge', () => {
    for (const c of matrix) {
      const { boxes } = justify(c.ratios, c)
      const rows = rowsOf(boxes)
      rows.forEach((row, i) => {
        const right = row[row.length - 1].left + row[row.length - 1].width
        assert.ok(right <= c.width, `no overflow: ${where(c)}`)
        const last = i === rows.length - 1
        if (!last) assert.equal(right, c.width, `row ${i} is flush: ${where(c)}`)
      })
    }
  })

  await t.test('the pictures of a row are as high as each other, the gaps are the gap, and rows follow each other without a hole', () => {
    for (const c of matrix) {
      const { boxes, height } = justify(c.ratios, c)
      const rows = rowsOf(boxes)
      let top = 0
      rows.forEach((row) => {
        for (const [i, b] of row.entries()) {
          assert.equal(b.height, row[0].height, where(c))
          assert.equal(b.top, top, where(c))
          if (i > 0) assert.equal(b.left, row[i - 1].left + row[i - 1].width + c.gap, `gap: ${where(c)}`)
        }
        top += row[0].height + c.gap
      })
      assert.equal(height, rows.length ? top - c.gap : 0, where(c))
    }
  })

  await t.test('every full row is the better choice: within the tolerance, or (where no choice is) the closer of "with" and "without" the next picture', () => {
    for (const c of matrix) {
      const { boxes } = justify(c.ratios, c)
      const rows = rowsOf(boxes)
      const space = Math.floor(c.width)
      // The height at which the pictures from..to-1 would fill the row, worked out again here.
      const fitted = (from, to) => (space - c.gap * (to - from - 1)) / c.ratios.slice(from, to).reduce((sum, r) => sum + r, 0)
      const low = c.target * (1 - TOLERANCE)
      const high = c.target * (1 + TOLERANCE)
      let from = 0
      rows.forEach((row, i) => {
        const to = from + row.length
        if (i < rows.length - 1) {
          const height = fitted(from, to)
          assert.ok(Math.abs(row[0].height - height) <= 1, `row ${i} is as high as it fills: ${where(c)}`)
          if (height < low - 1e-9 && to - from === 1) {
            // A picture that is too low by itself (a wide one in a narrow container) cannot be helped.
          } else if (height < low - 1e-9) {
            // Taken although it is too low: leaving the last picture out has to be too high, and further from the wanted height.
            const without = fitted(from, to - 1)
            assert.ok(without > high && Math.abs(without - c.target) >= Math.abs(height - c.target), `too low, but without is no better (${height} / ${without}): ${where(c)}`)
          } else if (height > high + 1e-9) {
            // Taken although it is too high: adding the next picture has to be too low, and further from the wanted height.
            const next = fitted(from, to + 1)
            assert.ok(next < low && Math.abs(next - c.target) >= Math.abs(height - c.target), `too high, but with the next is no better (${height} / ${next}): ${where(c)}`)
          }
        }
        from = to
      })
    }
  })

  await t.test('no giants: in a container that holds at least two pictures at the wanted height, no picture stands alone in a row much higher than wanted', () => {
    for (const c of matrix.filter((m) => moderate(m.name) && m.width >= 600)) {
      const rows = rowsOf(justify(c.ratios, c).boxes)
      rows.forEach((row, i) => {
        if (row.length === 1 && i < rows.length - 1) assert.ok(row[0].height <= c.target * 1.5, `single picture ${row[0].height}px high: ${where(c)}`)
      })
    }
  })

  await t.test('the last row, if it is not full, is as high as the row above it, and stands at the left', () => {
    for (const c of matrix) {
      const rows = rowsOf(justify(c.ratios, c).boxes)
      if (rows.length === 0) continue
      const last = rows[rows.length - 1]
      const right = last[last.length - 1].left + last[last.length - 1].width
      if (right === c.width) continue
      assert.equal(last[0].left, 0, `at the left: ${where(c)}`)
      if (rows.length > 1) assert.ok(Math.abs(last[0].height - rows[rows.length - 2][0].height) <= 1, `height of the row above: ${where(c)}`)
      else assert.ok(last[0].height <= Math.round(c.target) + 1, `not higher than wanted: ${where(c)}`)
    }
  })

  await t.test('pictures of one shape are one size, whichever row they are in (the last included)', () => {
    for (const c of matrix.filter((m) => uniform(m.name) && m.ratios.length > 0)) {
      const { boxes } = justify(c.ratios, c)
      const widest = Math.max(...boxes.map((b) => b.width))
      const narrowest = Math.min(...boxes.map((b) => b.width))
      const rows = rowsOf(boxes)
      const [first] = rows
      // The rows have the same count, except where the last one is short: then it is as high as the others.
      if (rows.length > 1 && rows.every((r, i) => i === rows.length - 1 || r.length === first.length)) {
        const tallest = Math.max(...boxes.map((b) => b.height))
        const lowest = Math.min(...boxes.map((b) => b.height))
        assert.ok(tallest - lowest <= 1, `one height: ${where(c)}`)
        assert.ok(widest - narrowest <= 1, `one width: ${where(c)}`)
      }
    }
  })

  await t.test('four pictures of one shape stand two by two as soon as two of them fit a row at the wanted height', () => {
    for (const width of [600, 768]) {
      const { boxes } = justify([1.5, 1.5, 1.5, 1.5], { width, target: 208, gap: 4 })
      assert.deepEqual(boxes.map((b) => b.row), [0, 0, 1, 1])
      assert.equal(boxes[0].width, boxes[2].width)
      assert.equal(boxes[1].width, boxes[3].width)
    }
  })

  await t.test('the arrangement does not depend on anything but its input', () => {
    for (const c of matrix.slice(0, 500)) assert.deepEqual(justify(c.ratios, c), justify([...c.ratios], { ...c }))
  })
})

test('no pictures: nothing, no height', () => {
  assert.deepEqual(justify([], { width: 800, target: 200, gap: 4 }), { boxes: [], height: 0 })
})

test('a ratio that is no number counts as 3:2, so the page does not break', () => {
  const { boxes } = justify([0, NaN, -1, 'x', 1.5], { width: 800, target: 200, gap: 4 })
  assert.equal(boxes.length, 5)
  assert.ok(boxes.every((b) => b.width > 0 && b.height > 0))
})

test('a long list is quick', () => {
  const next = random(5)
  const ratios = Array.from({ length: 20000 }, () => SHAPES[Math.floor(next() * SHAPES.length)])
  const started = performance.now()
  justify(ratios, { width: 1200, target: 220, gap: 4 })
  assert.ok(performance.now() - started < 200)
})
