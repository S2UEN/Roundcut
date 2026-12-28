import assert from 'node:assert/strict'
import test from 'node:test'
import { ranges, csv, xml, reviewTime } from '../src/review.ts'

const mark = (time, favorite = true) => ({ id: String(time), time, kind: 'Kill', note: '', favorite })

test('clamps and merges neighboring favorites without modifying the input', () => {
  const marks = [mark(59), mark(1), mark(13), mark(27, false), mark(62), mark(5), mark(-1)]
  assert.deepEqual(ranges(marks, 60), [{ start: 0, end: 17 }, { start: 51, end: 60 }])
  assert.equal(marks[0].time, 59)
  assert.deepEqual(ranges([mark(13), mark(1)], 20), [{ start: 0, end: 17 }])
  assert.deepEqual(ranges(marks, NaN), [])
})

test('exports all marker notes in order, escaped for spreadsheets', () => {
  const data = csv([{ ...mark(12), note: '=CMD()' }, { ...mark(2.125, false), note: 'one, "two"\nthree' }])
  assert.equal(data, 'Seconds,Event,Favorite,Note\r\n2.125,"Kill",No,"one, ""two""\nthree"\r\n12.000,"Kill",Yes,"\'=CMD()"\r\n')
})

test('writes linked frame-accurate video and two audio tracks with one URL', () => {
  const data = xml([mark(2.5), mark(20), mark(23)], 60, '\\\\?\\M:\\VOD\\A & B #é.mp4')
  assert.match(data, /<pathurl>file:\/\/\/M:\/VOD\/A%20%26%20B%20%23%C3%A9.mp4<\/pathurl>/)
  assert.match(data, /A &amp; B #é/)
  assert.equal(data.match(/<pathurl>/g).length, 1)
  assert.equal(data.match(/<clipitem /g).length, 6)
  assert.equal(data.match(/<link>/g).length, 18)
  assert.equal(data.match(/<start>0<\/start><end>390<\/end><in>0<\/in><out>390<\/out>/g).length, 3)
  assert.equal(data.match(/<start>390<\/start><end>1290<\/end><in>720<\/in><out>1620<\/out>/g).length, 3)
  assert.match(data, /<name>Highlights<\/name><duration>1290<\/duration>/)
})

test('rejects empty timelines and missing drive paths', () => {
  assert.throws(() => xml([], 10, 'M:/VOD/a.mp4'), /favorite/)
  assert.throws(() => xml([mark(1)], 10, 'a.mp4'), /local Windows drive/)
})

test('preview leads into kills and deaths without shifting source timestamps', () => {
  const kill = mark(209.8)
  assert.equal(reviewTime(kill), 206.8)
  assert.equal(kill.time, 209.8)
  assert.equal(reviewTime({ kind: 'Death', time: 65 }), 62)
  assert.equal(reviewTime(mark(1.2)), 0)
  assert.equal(reviewTime({ kind: 'Round', time: 65 }), 65)
})
