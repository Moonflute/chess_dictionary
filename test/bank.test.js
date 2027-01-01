import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEFAULT_POSITION } from 'chess.js'
import { diagrams, collectAnswers, fontPreview, meridaBoards, skakBoards } from '../src/bank/extract.js'
import { canonicalMoves, gradeRow, problemStep } from '../src/bank/grade.js'
import { changeProblem, emptyIndex, problems, register, syncBank } from '../src/bank/store.js'

const position = DEFAULT_POSITION.split(' ')[0]
const book = { id:'a'.repeat(64), name:'Original', fields:{} }
const base = { page:2, slot:1, number:7, answerPage:5, position, level:'초급', topic:'전술', excerpt:'1.e4 e5 2.Nf3' }
const row = gradeRow(base)
const ranks = ['rmbqkans','opopopop','0Z0Z0Z0Z','Z0Z0Z0Z0','0Z0Z0Z0Z','Z0Z0Z0Z0','POPOPOPO','SNALJBNR']

test('font encoding yields 64 squares, including whitespace-valued pieces', () => {
  assert.deepEqual(skakBoards(ranks.map(s => ({s}))),[position])
  const codes = [[15,23,13,28,19,25,11,94],[21,9,21,9,21,9,21,9],
    [5,5,5,5],[5,5,5,5],[5,5,5,5],[5,5,5,5],
    [8,20,8,20,8,20,8,20],[26,10,24,16,29,12,22,14]]
  const text = '!!!!!!!!"'+codes.map((r,i) => String.fromCharCode(63-i,...r)+'$').join('')
  assert.deepEqual(meridaBoards(text),[position])
})

test('a font illustration without a detected grid can be shown using its link or aligned ranks',()=>{
  const page = { height:800, links:[{x:2,y:1,w:16,h:20},{x:40,y:30,w:200,h:220},{x:70,y:101,w:520,h:200}],
    runs:ranks.concat(ranks).map((s,i)=>({s,x:60,y:100+i*20,w:160})) }
  assert.deepEqual(fontPreview(page,'merida',0),{x:40,y:30,size:200,height:220})
  assert.equal(fontPreview(page,'merida',1),undefined)
  assert.deepEqual(fontPreview(page,'skak',1),{x:60,y:240,size:160,height:165})
  page.runs[10].x+=90
  assert.equal(fontPreview(page,'skak',1),undefined)
  assert.equal(fontPreview(page,'skak',2),undefined)
})

test('multiple problems on a page pair use distinct reciprocal answer anchors', () => {
  const page = { n:2, width:600,height:810,ref:26,raw:'',
    runs:[{ s:'7',x:30,y:62 },{ s:'8',x:30,y:380 },...ranks.concat(ranks).map(s=>({s}))],
    links:[50,370].map(y => ({ x:20,y,w:40,h:22,to:40 })) }
  const rows = diagrams(page)
  assert.deepEqual(rows.map(r=>r.number),[7,8])
  collectAnswers({ n:5,width:600,height:810,ref:40,
    links:[80,112].map(y => ({ x:36,y,h:16,w:18,to:26 })),
    runs:['1.e4','1.d4'].flatMap((s,i) => [{ s:String(i+7),x:38,y:91+i*32,w:8,h:10 },{s,x:65,y:91+i*32,w:25,h:10}]),
  }, new Map([[26,rows]]))
  assert.deepEqual(rows.map(r=>r.excerpt),['1.e4','1.d4'])
  assert.deepEqual(rows.map(r=>r.answerPage),[5,5])
})

test('board play follows canonical SAN and advances over the reply, without grading invalid data', () => {
  assert.equal(row.review,'')
  assert.deepEqual(row.moves,['e4','e5','Nf3'])
  assert.deepEqual(problemStep(row,0,'d4'),{ cursor:0,result:'wrong' })
  assert.deepEqual(problemStep(row,0,'e4'),{ cursor:2,result:'' })
  assert.deepEqual(problemStep(row,2,'Nf3'),{ cursor:3,result:'right' })
  assert.equal(problemStep(row,1,'e5'),null)
  assert.equal(problemStep(row,3,'Nc6'),null)
  assert.deepEqual(canonicalMoves(DEFAULT_POSITION,'1. e4 e5 2.Nf3'),row.moves)
  assert.throws(() => canonicalMoves(DEFAULT_POSITION,'e4 e4'))
  for (const changes of [{ turn:'b' }, { position:'' }, { excerpt:'1.e4 e4' }, { excerpt:'' }, { issue:'해답 번호 확인' }]) {
    const invalid = gradeRow({ ...base,...changes })
    assert.ok(invalid.review)
    assert.equal(problemStep(invalid,0,'e4'),null)
  }
})

test('black to play, castling and scanned mates need explicit evidence', () => {
  const black = gradeRow({ ...base, excerpt:'8...e5 9.Nf3 Nc6' })
  assert.equal(black.review,'')
  assert.ok(black.fen.endsWith(' b - - 0 8'))
  assert.deepEqual(black.moves,['e5','Nf3','Nc6'])
  const castle = gradeRow({ ...base, position:'4k3/8/8/8/8/8/8/4K2R', excerpt:'1.O-O' })
  assert.equal(castle.review,'')
  assert.ok(castle.fen.includes(' w K '))
  const scan = { ...base, kind:'scan', position:'7k/8/5KQ1/8/8/8/8/8', excerpt:'1 . �g7#' }
  assert.deepEqual(gradeRow(scan).moves,['Qg7#'])
  assert.ok(gradeRow({ ...scan, uncertain:true }).review)
  assert.ok(gradeRow({ ...scan, excerpt:'1. g4' }).review)
})

function client(device) {
  return {
    device, state: { workbooks:emptyIndex(), problemLog:emptyIndex() },
    set(patch) { Object.assign(this.state,patch) }, schedule() {},
    storage: { async saveBank() {} },
    list() { return problems(this.state.workbooks.fields, this.state.problemLog.fields, [book]) },
  }
}

test('repeat conversion keeps IDs, attempts, corrections and deletions across renames', async () => {
  const a = client('pc')
  const other = { ...row,slot:2,number:8 }
  await register(a,book,[row,other])
  const [one,two] = a.list()
  assert.notEqual(one.id,two.id)
  changeProblem(a,one.key,{ star:true,note:'my note','try:first':'wrong',edit:{ ...row,topic:'핀' } })
  changeProblem(a,two.key,{ deleted:true })
  const result = await register(a,{ ...book,name:'New' },[row,other])
  assert.equal(result.added,0)
  assert.equal(a.list().length,1)
  const saved = a.list()[0]
  assert.equal(saved.id,one.id)
  assert.equal(saved.topic,'핀')
  assert.equal(saved.note,'my note')
  assert.equal(saved.star,true)
  assert.equal(saved.status,'wrong')
  await assert.rejects(register(a,book,[]))
  assert.equal(a.list().length,1)
})

test('private Drive sync keeps edits separate, merges concurrent attempts and reschedules in-flight changes', async () => {
  const files = new Map()
  function drive() {
    return {
      versions:new Map(),
      async privateFiles() { return [...files.values()] },
      async download(id) { return new Response(files.get(id).data) },
      async savePrivate(tag, data, properties) {
        const id = String(files.size)
        const item = { id,version:'1',appProperties:{ chessPrivate:tag,...properties },data }
        files.set(id,item)
        return item
      },
      async replace(id,data) {
        const item = files.get(id)
        item.version = String(Number(item.version)+1)
        item.data = data
        return item
      },
    }
  }
  const a=client('pc'), b=client('phone'), d1=drive(), d2=drive()
  await register(a,book,[row])
  await syncBank(a,d1)
  await syncBank(b,d2)
  assert.equal(b.list()[0].id,a.list()[0].id)
  const {key}=a.list()[0]
  changeProblem(a,key,{ 'try:pc':'right',note:'local' })
  changeProblem(b,key,{ 'try:phone':'wrong',star:true })
  await syncBank(a,d1)
  await syncBank(b,d2)
  await syncBank(a,d1)
  assert.equal(a.list()[0].attempts.length,2)
  assert.equal(b.list()[0].note,'local')
  assert.equal(a.list()[0].star,true)
  assert.equal(files.get('0').version,'1')
  assert.equal(files.size,3)
  changeProblem(a,key,{ note:'version two' })
  await syncBank(a,{ ...d1,replace:async (...args) => {
    changeProblem(a,key,{note:'latest'})
    return d1.replace(...args)
  } })
  assert.deepEqual(a.state.problemLog.dirty,['log'])
  await syncBank(a,d1)
  await syncBank(b,d2)
  assert.equal(b.list()[0].note,'latest')
  files.get('0').version = '4'
  files.get('0').data = JSON.stringify({ schema:1,entry:{ at:2,value:{ title:'invalid',rows:[{}] } } })
  await assert.rejects(syncBank(b,d2),/형식/)
  assert.equal(b.list().length,1)
})

test('last partial row of a scanned three-column page preserves the number links and the answer area', () => {
  const links = Array.from({ length:11 }, (_,i) => ({
    x:50+180*(i%3), y:50+190*Math.floor(i/3), w:42, h:18,to:12,
  }))
  const rows = diagrams({ ref:11, n:3, links, runs:[], width:612, height:868 })
  assert.equal(rows.length,11)
  assert.ok(rows.every(row => row.kind==='scan' && row.box.size > 130))
  const answers = Array.from({length:11},(_,i) => ({ x:52, y:90+i*18, w:28,h:13,to:11 }))
  collectAnswers({ links:answers, runs:[], width:612, height:868, n:5, ref:12 }, new Map([[11,rows]]))
  assert.equal(rows[0].answerBox.h,18)
  assert.equal(rows[10].answerPage,5)
})

test('untrusted image payloads do not enter a workbook', async () => {
  const a = client('tablet')
  await assert.rejects(register(a,book,[{ ...row,clip:'https://example.test/unsafe' }]))
  await assert.rejects(register(a,book,[{ ...row,clip:'data:image/svg+xml;base64,AAAA' }]))
  assert.equal(a.list().length,0)
})

test('the summary separates verified keys from scan self-checks and position corrections', async () => {
  const a=client('tablet')
  const scan={ ...row,slot:2,moves:[],review:'스캔 결과 확인',clip:'data:image/webp;base64,AAAA' }
  const invalid={ ...scan,slot:3,review:'기물 배치 확인' }
  assert.deepEqual(await register(a,book,[row,scan,invalid]), { added:3,total:3,automatic:1,manual:1,review:1 })
  changeProblem(a,a.list()[1].key,{ edit:{ fen:row.fen,moves:row.moves,topic:'전술',level:'초급' } })
  changeProblem(a,a.list()[2].key,{ deleted:true })
  assert.deepEqual(await register(a,book,[row,scan,invalid]), { added:0,total:2,automatic:2,manual:0,review:0 })
})
