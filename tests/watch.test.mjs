import test from 'node:test'
import assert from 'node:assert/strict'
import {settled,sameFile,reviewKey} from '../src/watch.ts'

const a={name:'a.mp4',path:'a.mp4',size:1000,modified:1}
const b={name:'b.mp4',path:'b.mp4',size:2000,modified:2}

test('new files wait until both size and modification time settle',()=>{
 const current=[a]
 const growing={...b,size:3000}
 const finished={...growing,modified:3}
 assert.equal(settled(current,current,[b,a]),current)
 assert.equal(settled(current,[b,a],[growing,a]),current)
 assert.equal(settled(current,[growing,a],[finished,a]),current)
 assert.deepEqual(settled(current,[finished,a],[finished,a]),[finished,a])
 assert.deepEqual(settled([], [{...b,size:0}],[{...b,size:0}]),[])
})
test('existing files preserve object identity, replacements invalidate queue entries',()=>{
 const files=[a,b]
 assert.equal(settled(files,files,[{...a},{...b}]),files)
 assert.deepEqual(settled(files,files,[b]),[b])
 const changed={...a,modified:10}
 assert.equal(sameFile(a,changed),false)
 assert.equal(sameFile(a,{...a,size:2}),false)
 assert.notEqual(reviewKey(a),reviewKey(changed))
 assert.deepEqual(settled(files,files,[changed,b]),[b])
})
