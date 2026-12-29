import assert from 'node:assert/strict'
import test from 'node:test'
import {smartHighlights} from '../src/smart.ts'
import {defaults,valid} from '../src/clips.ts'

const mark=(time,kind='Kill',extra={})=>({id:kind+time,time,kind,note:'',favorite:false,...extra})
const kill=time=>mark(time)
const round={number:1,start:10,live:40,end:120,won:true}
const suggest=(marks,rounds=[],prefs={})=>smartHighlights(marks,rounds,200,{...defaults,...prefs})

test('ranked moments explain bonuses and keep the original markers intact',()=>{
  const marks=[kill(80),kill(10),mark(30,'Kill',{headshot:true,weapon:'Sheriff'}),
    mark(60,'Kill',{favorite:true}),mark(12,'Kill',{weapon:'Vandal',headshot:true}),kill(100)]
  const original=structuredClone(marks)
  const picks=suggest(marks)
  assert.deepEqual(marks,original)
  assert.deepEqual(picks.map(h=>h.time),[10,60,30,80,100])
  const [first]=picks
  assert.equal(first.weapon,'Vandal')
  assert.equal(first.headshots,1)
  assert.equal(first.streak,2)
  assert.deepEqual(first.reasons,['2K +33','Rapid 2K +8','1 HS +5'])
  assert.equal(first.score,46)
  assert.equal(picks.at(-1).weapon,'')
})

test('separate fights keep round context and a post-plant clutch includes the result',()=>{
  const marks=[kill(54),kill(55),kill(113),mark(114,'Death')]
  const rounds=[{...round,clutch:true,opponents:2,clutchStart:108}]
  const [clutch,burst]=suggest(marks,rounds)
  assert.deepEqual([clutch.start,clutch.end,clutch.kills,clutch.opponents],[105,123,1,2])
  assert.match(clutch.name,/Part 2 · 1v2 Clutch\?/)
  assert.deepEqual([burst.start,burst.end,burst.clutch,burst.streak],[46,59,false,2])
  assert.ok(burst.reasons.includes('3K round +6'))
  assert.notEqual(clutch.id,burst.id)
  const [short]=suggest(marks,rounds,{before:4,after:4})
  assert.equal(short.start,108)
  assert.equal(short.end,123)
})

test('a clutch without a recent kill still gets a short finish',()=>{
  const [result,entry]=suggest([kill(47)],[{...round,clutch:true}])
  assert.deepEqual([result.kills,result.start,result.end],[0,112,123])
  assert.equal(result.clutch,true)
  assert.doesNotMatch(result.name,/1v|0K/)
  assert.equal(entry.clutch,false)
  assert.equal(entry.end,51)
  assert.deepEqual(suggest([],[{...round,won:false,clutch:true}]),[])
})

test('round windows can overlap without awarding a rapid streak',()=>{
  const kills=[50,54,63,67,70].map(kill)
  const [ace]=suggest(kills,[{...round,ace:true}])
  assert.equal(ace.ace,true)
  assert.equal(ace.kills,5)
  assert.equal(ace.streak,3)
  assert.equal(ace.score,100)
  assert.equal(suggest(kills,[],{gap:9})[0].ace,false)
  assert.equal(suggest(kills,[],{gap:9})[0].streak,5)
  assert.equal(suggest(kills).length,2)
})

test('death and boundary markers reset streaks and manual plays are retained',()=>{
  for(const kind of ['Match start','Round','Death','Match end']){
    const picks=suggest([kill(10),mark(11,kind),kill(12)])
    assert.deepEqual(picks.map(h=>[h.streak,h.start,h.end]),[[1,2,11],[1,11,16]])
  }
  const [clutch,ace]=suggest([mark(40,'Ace'),kill(46),mark(70,'Clutch'),kill(72)])
  assert.ok(clutch.clutch&&ace.ace)
  assert.doesNotMatch(clutch.name+ace.name,/\?/)
})

test('clip settings respect the file, round bounds and moments outside detected rounds',()=>{
  const rounds=[round,{...round,number:2,start:127,end:198,live:157}]
  const picks=suggest([0,11,119,124,128,199].map(kill),rounds,{before:10,after:7})
  assert.deepEqual(picks.map(h=>[h.time,h.start,h.end,h.round]).sort((a,b)=>a[0]-b[0]),[
    [0,0,7,undefined],[11,10,18,1],[119,109,123,1],[124,123,127,undefined],
    [128,127,135,2],[199,189,200,2],
  ])
  for(const p of picks)assert.ok(valid(p.start,p.end,200)&&p.start<=p.time&&p.time<=p.end)
  assert.deepEqual(suggest([NaN,Infinity,-1,300].map(kill)),[])
  assert.deepEqual(smartHighlights([kill(0)],[],0,defaults),[])
})
