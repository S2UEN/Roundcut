import test from 'node:test'
import assert from 'node:assert/strict'
import {recoverQueue,remaining} from '../src/resume.ts'
const vod={name:'test.mp4',path:'test.mp4',modified:100,size:10}
test('recover interrupted scans without re-running a committed job or duplicating files',()=>{
 const entry={id:'scan',vod}
 const queue=JSON.stringify([entry,entry,{id:'next',vod:{...vod,path:'second.mp4'}},null,{id:'x',vod:{}}])
 assert.deepEqual(recoverQueue(queue,()=>undefined).map(j=>j.id),['scan','next'])
 assert.deepEqual(recoverQueue(queue,()=>entry.id).map(j=>j.id),['next'])
 assert.deepEqual(recoverQueue('bad',()=>undefined),[])
})
test('ETA waits for enough progress and does not promise an exact finish time',()=>{
 assert.equal(remaining(2,20000),'')
 assert.equal(remaining(50,1000),'')
 assert.equal(remaining(50,8000),'~8s left')
 assert.equal(remaining(10,12000),'~2 min left')
 assert.equal(remaining(100,25000),'')
})
