import test from 'node:test'
import assert from 'node:assert/strict'
import {splitReport,summarize} from '../src/match.ts'

const kill=time=>({kind:'Kill',time})
const death=time=>({kind:'Death',time})
const rounds=[
 {number:1,start:4,live:44,end:119,won:true},
 {number:2,start:125,live:155,end:245,won:false},
]
const match={mode:'Swiftplay',rounds,solo:[80,170],start:4,end:245}

test('the solo confirmation must finish before death and round end',()=>{
 const clutch=(t,marks=[])=>summarize({...match,solo:[t]},marks).rounds[0].clutch
 assert.equal(clutch(63.8,[death(64.4)]),false)
 assert.equal(clutch(63.8,[death(64.6)]),true)
 assert.equal(clutch(118.4),false)
 assert.equal(clutch(118.2),true)
})

test('match boundaries use first buy, live rounds and the deciding score transition',()=>{
 const {hits}=splitReport({...match,events:[kill(50),death(187)]})
 assert.deepEqual(hits.map(h=>[h.kind,h.time]),[
  ['Match start',4],['Round',44],['Kill',50],['Round',155],['Death',187],['Match end',245]
 ])
 assert.deepEqual(splitReport([kill(4)]),{hits:[kill(4)]})
})

test('a post-plant win counts when the last player dies after going solo',()=>{
 assert.equal(summarize(match,[kill(86),death(88)]).rounds[0].clutch,true)
})

test('clutch odds use the first solo window before death or remain unknown',()=>{
 const marks=[kill(86),death(88)]
 const solo=[3,80,82,89]
 const first=counts=>summarize({...match,solo,opponents:counts},marks).rounds[0]
 assert.equal(first([4,2,1,5]).opponents,2)
 assert.equal(first([4,2,1,5]).clutchStart,80)
 for(const counts of [undefined,[4,null,1],[4,0],[4,6],[4,1.5]])assert.equal(first(counts).opponents,undefined)
})

test('groups distant kills within a round without crossing into the next buy',()=>{
 const marks=[kill(155),kill(119),kill(46),kill(125),kill(101)]
 const result=summarize(match,marks)
 assert.deepEqual(result.groups.map(g=>[g.time,g.last,g.count]),[[46,119,3],[125,155,2]])
 assert.equal(result.rounds[0].clutch,true)
 assert.equal(result.rounds[1].clutch,false)
 assert.equal(result.rounds[0].ace,false)
})

test('solo HUD during spectating is not a personal clutch and 5K TDM never means ace',()=>{
 const five=[46,57,67,73,78].map(kill)
 const result=summarize(match,[...five,death(79)])
 assert.ok(result.rounds[0].ace)
 assert.equal(result.rounds[0].clutch,false)
 assert.equal(summarize({...match,solo:[]},five).rounds[0].clutch,false)
 assert.deepEqual(summarize({mode:'Team Deathmatch',rounds:[],solo:[]},five),{groups:[],rounds:[]})
 assert.equal(summarize(match,five.slice(1)).rounds[0].ace,false)
})
