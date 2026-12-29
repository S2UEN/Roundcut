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

test('CSV preserves unknown shot types and escapes weapon labels',()=>{
 const data=csv([{...mark(12),weapon:'=Test',headshot:false},{...mark(3),headshot:true},mark(4)])
 assert.match(data,/Note,Weapon,Headshot/)
 assert.ok(data.includes(`12.000,"Kill",Yes,"","'=Test",No`))
 assert.ok(data.includes('3.000,"Kill",Yes,"","",Yes'))
 assert.ok(data.includes('4.000,"Kill",Yes,"","",\r\n'))
})

test('favorites export one stereo component per edit with frame-accurate boundaries', () => {
  const data = xml([mark(2.5), mark(20), mark(23)], 60, '\\\\?\\M:\\VOD\\A & B #é.mp4')
  assert.match(data, /src="file:\/\/\/M:\/VOD\/A%20%26%20B%20%23%C3%A9.mp4"/)
  assert.match(data, /A &amp; B #é/)
  assert.equal(data.match(/<media-rep /g).length, 1)
  assert.match(data, /audioSources="1" audioChannels="2" audioRate="48000"/)
  assert.match(data, /audioLayout="stereo" audioRate="48k"/)
  assert.equal(data.match(/<audio-channel-source /g).length,2)
  assert.equal(data.match(/srcCh="1, 2"/g).length,2)
  assert.match(data, /offset="0\/60s" start="0\/60s" duration="390\/60s"/)
  assert.match(data, /offset="390\/60s" start="720\/60s" duration="900\/60s"/)
  assert.match(data, /<sequence .*duration="1290\/60s"/)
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
  assert.match(data, /<sequence .*duration="91\/60s"/)
  assert.deepEqual([...data.matchAll(/<media-rep .*?src="([^"]+)"/g)].map(m=>m[1]),
    ['file:///M:/VOD/A%20%26%20B.mp4', 'file:///M:/VOD/C.mp4'])
  assert.match(data, /<asset id="r2" .*duration="7200\/60s"/)
  assert.match(data, /<asset id="r3" .*duration="600\/60s"/)
  const items = [...data.matchAll(/<asset-clip ref="([^"]+)" .*?offset="(\d+)\/60s" start="(\d+)\/60s" duration="(\d+)\/60s"/g)]
  assert.deepEqual(items.map(m=>m.slice(1)),[
    ['r2','0','4230','60'],
    ['r3','60','570','30'],
    ['r2','90','0','1'],
  ])
  assert.equal(data.match(/<audio-channel-source srcCh="1, 2"/g).length,3)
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
