import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SQUARES } from 'chess.js'
import { bookSamples } from '../src/reader/diagramMemory.js'
import { setupFen } from '../src/reader/study.js'
import { fontCells, scanCandidates } from '../src/learning/recognition.js'
import { changedTiles, learnTiles, missingSamples, prepareEdit } from '../src/bank/corrections.js'
import { gradeRow } from '../src/bank/grade.js'
import { previewRegion, printedBox, sourceBox } from '../src/bank/extract.js'
import { changeProblem, emptyIndex, pendingCorrections, problems, register, rememberCorrections, saveProblemEdit, syncBank } from '../src/bank/store.js'
import { conversionReport } from '../src/bank/management.js'

const book = { id:'f'.repeat(64),name:'Book',fields:{} }
const fen = symbol => setupFen({e1:'K',e8:'k',c3:symbol},'b','')
const row = { page:6,slot:2,number:14,topic:'전술',level:'초급',moves:[],review:'기물 배치 확인',
  excerpt:'1...Kd7',fen:fen('B'),box:{x:60,y:55,size:132} }
const fix = { fen:fen('P'),topic:row.topic,level:row.level,moves:[] }
const tile = SQUARES.indexOf('c3')
function page(index) {
  const bytes = new Uint8Array(320*320).fill(183)
  const corner = Math.floor(index/8)*40*320+index%8*40
  for (let x=10;x<30;x++) for (let y=10;y<30;y++) {
    bytes[corner+y*320+x] = x<16 || y>=24 ? 22 : 255
  }
  return bytes
}
async function client() {
  const shelf = {
    device:'a',state:{workbooks:emptyIndex(),problemLog:emptyIndex()},
    set(patch) { Object.assign(this.state,patch) }, storage:{async saveBank() {}}, schedule() {},
    rows() { return problems(this.state.workbooks.fields,this.state.problemLog.fields,[book]) },
    samples() { return bookSamples(book,this.state.problemLog.fields) },
  }
  await register(shelf,book,[row])
  return shelf
}

test('a black-to-play problem teaches the printed square in the same PDF, including in a new browser',async()=>{
  const a = await client()
  const { key } = a.rows()[0]
  const edit = prepareEdit(row,fix)
  assert.deepEqual(missingSamples(row,edit),[{ tile,from:'B',symbol:'P' }])
  changeProblem(a,key,{ edit,note:'keep',star:true,'try:one':'wrong' })
  assert.equal(a.rows()[0].correction,'보정 대기')
  assert.ok(a.rows()[0].review)
  const learned = learnTiles(row,edit,page(tile))
  rememberCorrections(a,[{ key,edit,learned }])
  assert.equal(a.rows()[0].correction,'보정 1칸')
  assert.equal(a.samples().length,1)
  assert.deepEqual(bookSamples({...book,id:'a'.repeat(64)},a.state.problemLog.fields),[])
  const saved = []
  const writer = { versions:new Map(), async privateFiles(){return []},async savePrivate(tag,data,attrs) {
    const record = { id:tag,version:'1',appProperties:{ ...attrs,chessPrivate:tag },data }
    saved.push(record)
    return record
  } }
  await syncBank(a,writer)
  const b = await client()
  b.device = 'b'
  b.state.workbooks = emptyIndex()
  const reader = { versions:new Map(), async privateFiles(){ return saved },
    async download(id) {return new Response(saved.find(item=>item.id===id).data)} }
  await syncBank(b,reader)
  assert.deepEqual(a.rows(),b.rows())
  const target = SQUARES.indexOf('f5')
  const symbols = SQUARES.map(s=>s==='f5' ? 'B' : s==='e1' ? 'K' : s==='e8' ? 'k' : '.')
  let i=0
  const [top,original] = scanCandidates(page(target),()=>({symbol:symbols[i++%64],score:1}),b.samples())
  assert.equal(top.cells[target].symbol,'P')
  assert.equal(original.cells[target].symbol,'B')
  assert.equal(fontCells(page(tile),row.fen.split(' ')[0],b.samples())[tile].symbol,'P')
  const bad = saved.find(item=>item.id==='problem-log-v1')
  const log = JSON.parse(await bad.data.text())
  log.fields[key+':edit'].value.samples[0].shape = 'not a descriptor'
  bad.data = JSON.stringify(log)
  bad.version = '2'
  await assert.rejects(syncBank(b,reader),/형식/)
  assert.deepEqual(a.rows(),b.rows())
})

test('turn and answer changes do not teach pieces, and a later correction replaces or clears the old example',()=>{
  assert.deepEqual(changedTiles(row.fen,row.fen.replace(' b ',' w ')),[])
  assert.deepEqual(missingSamples(row,prepareEdit(row,{...fix,fen:row.fen,moves:['Kd7']})),[])
  const learned = learnTiles(row,prepareEdit(row,fix),page(tile))
  const update = prepareEdit(learned,{...fix,fen:fen('N')})
  assert.deepEqual(update.samples,[{ ...learned.samples[0],symbol:'N' }])
  const restored = prepareEdit(update,{...fix,fen:row.fen})
  assert.equal(restored.samples,undefined)
  assert.deepEqual(missingSamples(update,restored),[])
  assert.deepEqual(missingSamples(row,{ ...fix,moves:['Kd7'] }),[{ tile,from:'B',symbol:'P' }])
})

test('late PDF reads cannot resurrect a deleted problem or overwrite a new edit',async()=>{
  const a = await client()
  const {key} = a.rows()[0]
  const edit = prepareEdit(row,fix)
  const result = {key,edit,learned:learnTiles(row,edit,page(tile))}
  changeProblem(a,key,{edit})
  changeProblem(a,key,{edit:prepareEdit(row,{...fix,fen:fen('N')})})
  rememberCorrections(a,[result])
  assert.equal(a.rows()[0].fen,fen('N'))
  assert.deepEqual(a.samples(),[])
  changeProblem(a,key,{edit})
  rememberCorrections(a,[result])
  assert.equal(a.samples().length,1)
  changeProblem(a,key,{deleted:true})
  rememberCorrections(a,[result])
  assert.deepEqual(a.samples(),[])
  assert.deepEqual(a.rows(),[])
})

test('an offline edit and a legacy edit are recoverable without taking printed tiles from another slot',async()=>{
  const a = await client()
  a.cached = new Set()
  a.state.cacheBooks = new Map()
  await register(a,book,[{...row,slot:1,number:13}])
  const [first,second] = a.rows()
  changeProblem(a,first.key,{edit:{ ...fix,moves:['Kd7'] }})
  saveProblemEdit(a,second,fix)
  await a.learning
  const pending = () => pendingCorrections(book.id,a.state.workbooks.fields[book.id].value.rows,a.state.problemLog.fields)
  assert.deepEqual(pending().map(r=>r.key),[first.key,second.key])
  assert.ok(a.rows()[1].review)
  assert.equal(a.rows()[0].review,'')
  const [one,two] = pending()
  rememberCorrections(a,[{ ...two,learned:learnTiles(two.row,two.edit,page(tile)) }])
  assert.deepEqual(pending(),[one])
  assert.equal(a.samples().length,1)
  saveProblemEdit(a,a.rows()[1],{ ...fix, moves:['Kd7'] })
  assert.equal(a.samples().length,1)
  assert.equal(a.rows()[1].review,'')
  assert.deepEqual(pending(),[one])
})

test('a retry checks a new answer against the corrected position while preserving personal records',async()=>{
  const a = await client()
  const {key} = a.rows()[0]
  const edit = learnTiles(row,prepareEdit(row,fix),page(tile))
  changeProblem(a,key,{edit,star:true,note:'memo','try:one':'wrong'})
  const [target] = a.rows()
  const wrong = {...row,review:'',moves:['Kd7']}
  assert.equal((await register(a,book,[wrong],[target])).retry.matched,0)
  const solved = gradeRow({...row,kind:'skak',fixedFen:edit.fen,turn:'b',position:edit.fen.split(' ')[0]})
  assert.equal(solved.review,'')
  assert.equal((await register(a,book,[solved],[target])).retry.recovered,1)
  const [after] = a.rows()
  assert.equal(after.fen,edit.fen)
  assert.equal(after.review,'')
  assert.deepEqual(after.moves,['Kd7'])
  assert.equal(after.note,'memo')
  assert.ok(after.star)
  assert.equal(after.status,'wrong')
  assert.deepEqual(a.samples(),edit.samples)
  assert.equal(conversionReport([after]).corrected,1)
})

test('font diagrams match a unique source region rather than an adjacent board',()=>{
  const left = {x:10,y:20,size:40},right = {...left,x:100}
  const point = {x:118,y:30}
  assert.equal(printedBox(point,[left,right]),right)
  assert.equal(printedBox(point,[left]),undefined)
  assert.equal(printedBox(point,[right,{...right,x:102}]),undefined)
})

test('the reference uses the saved question region or its one-based page slot on old workbooks',()=>{
  const page = {width:600,height:800}
  const boxes = [{x:0,y:10,size:200},{x:300,y:20,size:200,height:190}]
  assert.equal(sourceBox(page,row,boxes),row.box)
  const old = {...row,box:undefined,answerPage:99,answerBox:boxes[0]}
  const box = sourceBox(page,old,boxes)
  assert.equal(box,boxes[1])
  assert.deepEqual(previewRegion(page,box),{x:293,y:13,width:214,height:204,whole:false})
  assert.deepEqual(previewRegion(page,sourceBox(page,old,[boxes[0]])),{...page,x:0,y:0,whole:true})
})

test('the printed frame stays on the page and invalid crops fall back to the original page',()=>{
  const page = {width:300,height:500}
  const box = {x:0,y:304,size:200,height:196}
  assert.deepEqual(previewRegion(page,box),{x:0,y:297,width:207,height:203,whole:false})
  for (const change of [{x:-1},{y:320},{height:0},{size:302},{x:NaN}]) {
    const invalid = sourceBox(page,{...row,box:{...box,...change}},[box,box])
    assert.equal(invalid,undefined)
    assert.equal(previewRegion(page,invalid).whole,true)
  }
})
