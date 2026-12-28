import assert from 'node:assert/strict'
import test from 'node:test'
import { ranges, csv, xml, clipXml, reviewTime } from '../src/review.ts'
import { defaults, stamp, suggest, valid } from '../src/clips.ts'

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

test('multi-source XML keeps manual cut order and reuses source references on all tracks', () => {
  const a = {path:'M:/VOD/A & B.mp4', duration:120}
  const b = {path:'M:/VOD/C.mp4', duration:10}
  const data = clipXml([
    {...a, start:70.5, end:71.5},
    {...b, start:9.5, end:10},
    {...a, start:0, end:1/60},
  ])
  assert.match(data, /<name>Highlights<\/name><duration>91<\/duration>/)
  assert.deepEqual([...data.matchAll(/<pathurl>([^<]+)<\/pathurl>/g)].map(m=>m[1]),
    ['file:///M:/VOD/A%20%26%20B.mp4', 'file:///M:/VOD/C.mp4'])
  const items = [...data.matchAll(/<clipitem id="([^"]+)">([\s\S]*?)<\/clipitem>/g)]
  assert.equal(items.length, 9)
  const expected = [
    ['A &amp; B.mp4', 7200, 0, 60, 4230, 4290, 'source-1'],
    ['C.mp4', 600, 60, 90, 570, 600, 'source-2'],
    ['A &amp; B.mp4', 7200, 90, 91, 0, 1, 'source-1'],
  ]
  for (const [i, [, id, body]] of items.entries()) {
    const cut = i % 3
    assert.equal(id, 'cut-' + (cut+1) + '-' + Math.floor(i/3))
    const values = ['name','duration','start','end','in','out'].map(tag =>
      body.match(new RegExp('<'+tag+'>([^<]+)</'+tag+'>'))[1])
    assert.deepEqual([...values, body.match(/<file id="([^"]+)"/)[1]], expected[cut].map(String))
    assert.equal(body.includes('<pathurl>'), i < 2)
    assert.deepEqual([...body.matchAll(/<linkclipref>([^<]+)<\/linkclipref>/g)].map(m=>m[1]),
      [0,1,2].map(t=>'cut-'+(cut+1)+'-'+t))
  }
})

test('empty, out-of-bounds, and zero-frame selections cannot produce a timeline', () => {
  assert.throws(()=>clipXml([]), /highlight/i)
  const cut = {path:'M:/VOD/A.mp4', start:0, end:1, duration:2}
  for (const patch of [{start:-1}, {end:3}, {end:0.001}, {start:1}, {duration:NaN}, {end:Infinity}]) {
    assert.throws(()=>clipXml([cut, {...cut, ...patch}]), /boundaries/)
  }
})

test('clip suggestions respect VOD edges and keep preview pre-roll independent', () => {
  assert.deepEqual(suggest(20,60,defaults), {start:12,end:24})
  assert.deepEqual(suggest(0,60,defaults), {start:0,end:4})
  assert.deepEqual(suggest(60,60,defaults), {start:52,end:60})
  assert.deepEqual(suggest(1,2,defaults), {start:0,end:2})
  const prefs = {preRoll:1,before:3.5,after:2}
  assert.deepEqual(suggest(20,60,prefs), {start:16.5,end:22})
  assert.equal(reviewTime(mark(20), prefs.preRoll), 19)
  assert.equal(reviewTime(mark(20), 0), 20)
})

test('clip validation allows exactly one 60 fps frame and rejects invalid ranges', () => {
  assert.ok(valid(0,1/60,1))
  assert.ok(valid(59+59/60,60,60))
  assert.ok(valid(0,60,60))
  for (const [start,end] of [[-1,3],[4,4],[7,4],[0,1/120],[1,60.01],[NaN,2],[0,Infinity]]) {
    assert.equal(valid(start,end,60), false)
  }
  assert.equal(stamp(59.999), '01:00.00')
  assert.equal(stamp(209.8), '03:29.80')
})
