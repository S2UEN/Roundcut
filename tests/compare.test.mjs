import test from 'node:test'
import assert from 'node:assert/strict'
import { compare, reviewed } from './compare.mjs'

const kill = time => ({kind:'Kill', time})
const death = time => ({kind:'Death', time})

test('quoted and unquoted event CSV, BOM and multiline notes', () => {
  const csv = '\uFEFF"Seconds","Event","Note"\r\n"5","Kill","x, ""q""\ny"\r\n6,Round,\r\n8.5,Death,'
  assert.deepEqual(reviewed(csv), [kill(5),death(8.5)])
  assert.throws(() => compare([], reviewed('Seconds,Event\n,Death')))
})

test('maximize matches even when nearest neighbor would strand a kill', () => {
  const { Kill } = compare([kill(10.1), kill(9.3)], [kill(10.7), kill(10)])
  assert.equal(Kill.tp, 2)
  assert.equal(Kill.meanAbsSec, 0.65)
  assert.equal(Kill.maxAbsSec, 0.7)
})

test('use closest of duplicates and match only events of the same kind within one second', () => {
  const result = compare([kill(2.1), kill(2.8), death(5), kill(7)], [kill(2), kill(5), death(6), death(7)])
  assert.equal(result.Kill.tp, 1)
  assert.deepEqual(result.Kill.extra, [2.8,7])
  assert.deepEqual(result.Kill.missed, [5])
  assert.equal(result.Kill.precision, 0.3333)
  assert.equal(result.Kill.recall, 0.5)
  assert.equal(result.Death.tp, 1)
  assert.deepEqual(result.Death.missed, [7])
  assert.equal(result.Death.pairs[0].deltaSec, -1)
  assert.equal(compare([],[]).Kill.precision, null)
})
