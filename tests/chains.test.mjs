import assert from 'node:assert/strict'
import test from 'node:test'
import {chains} from '../src/chains.ts'

const mark=(time,kind='Kill')=>({id:kind+time,time,kind,note:'',favorite:false})

test('one maximal chain per burst, with a configurable gap between consecutive kills',()=>{
  const marks=[mark(22),mark(6),mark(0),mark(12),mark(19),mark(36)]
  const before=structuredClone(marks)
  assert.deepEqual(chains(marks),[
    {id:'chain-Kill0',time:0,last:12,count:3},
    {id:'chain-Kill19',time:19,last:22,count:2}
  ])
  assert.deepEqual(chains(marks,7),[{id:'chain-Kill0',time:0,last:22,count:5}])
  assert.deepEqual(chains(marks,2),[])
  assert.deepEqual(marks,before)
})

test('deaths and boundaries split bursts, while annotation markers do not',()=>{
  for(const kind of ['Death','Round','Match start','Match end']){
    const markers=[mark(1),mark(2),mark(3,kind),mark(4),mark(4.5,'Clutch'),mark(5)]
    assert.deepEqual(chains(markers).map(c=>[c.time,c.last]),[[1,2],[4,5]])
  }
})

test('allow detector hits at the same instant and precise decimal gaps',()=>{
  const marks=[mark(2.3),{...mark(2.3),id:'second'},mark(2.4),mark(2.501)]
  assert.deepEqual(chains(marks,.1),[{id:'chain-Kill2.3',time:2.3,last:2.4,count:3}])
  assert.deepEqual(chains([mark(-1),mark(NaN),mark(Infinity),mark(2)]),[])
  for(const gap of [-1,0,NaN,Infinity])assert.deepEqual(chains(marks,gap),[])
})
