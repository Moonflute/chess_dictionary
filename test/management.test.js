import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEFAULT_POSITION } from 'chess.js'
import { conversionReport, retryPlan } from '../src/bank/management.js'
import { changeProblem, emptyIndex, problems, recordOpening, register, syncBank } from '../src/bank/store.js'
import { legacyPractice, openingHistory, roundEntry, validOpeningLog } from '../src/learning/openings.js'
import { bankActivity } from '../src/learning/activity.js'
import { dayKey, monthStats } from '../src/learning/records.js'
import { mergeFields, patchFields } from '../src/reader/study.js'

const book = { id:'b'.repeat(64), name:'Workbook',fields:{} }
const base = { page:4,slot:1,number:12,answerPage:45, topic:'전술',level:'초급',
  fen:DEFAULT_POSITION, moves:['e4'],review:'',excerpt:'1.e4' }
const issue = { ...base,slot:2,number:13,moves:[],review:'정답 수순 확인' }
const manual = { ...issue,slot:3,number:14,review:'스캔 결과 확인',clip:'data:image/png;base64,AAAA' }

function client(device='test') {
  return {
    device, state:{ workbooks:emptyIndex(), problemLog:emptyIndex(), openingLog:emptyIndex() },
    storage:{ async saveBank() {} }, schedule(){},
    set(patch) { Object.assign(this.state,patch) },
    rows() { return problems(this.state.workbooks.fields,this.state.problemLog.fields,[book]) },
  }
}

test('conversion report includes manual, corrected and missing solutions without counting edits as recognition',async () => {
  const a=client()
  await register(a,book,[base,issue,manual])
  assert.deepEqual(conversionReport(a.rows()),{
    recognized:1,total:3,corrected:0,manual:1,review:1,rate:33.3,reasons:[['정답 수순 확인',1]],
  })
  const [,two,three]=a.rows()
  changeProblem(a,two.key,{ edit:base })
  changeProblem(a,three.key,{ deleted:true })
  const result=conversionReport(a.rows())
  assert.equal(result.rate,50)
  assert.equal(result.corrected,1)
  assert.equal(result.review,0)
  assert.equal(conversionReport([]).rate,null)
})

test('targeted scans cover sibling and continuation pages, retaining page-relative slots',() => {
  const neighbor = { ...base,page:5 }
  const plan = retryPlan([issue],[base,issue,neighbor,{...base,page:6,answerPage:51}])
  for (const n of [4,5,45,46]) assert.ok(plan.include(n))
  assert.equal(plan.include(6),false)
  assert.equal(plan.match(base),undefined)
  assert.equal(plan.match(issue),issue)
  assert.equal(retryPlan([{...issue,answerPage:undefined}],[]).include(51),true)
})

test('only requested failures can change and a weaker scan never removes an existing answer',async () => {
  const a=client()
  await register(a,book,[base,issue,manual])
  const [one,two,three]=a.rows()
  changeProblem(a,two.key,{ 'try:a':'wrong',note:'test',star:true })
  const better={...issue,review:'',moves:['Nf3']}
  const result=await register(a,book,[{...base,moves:['d4']},better,{...manual,review:'기물 배치 확인'},{...base,page:8}],[two,three])
  assert.deepEqual(result.retry,{requested:2,matched:2,recovered:1,selfCheck:0})
  assert.equal(result.added,0)
  const next=a.rows()
  assert.deepEqual(next[0],one)
  assert.equal(next[1].key,two.key)
  assert.equal(next[1].note,'test')
  assert.equal(next[1].status,'wrong')
  assert.equal(next[1].star,true)
  assert.equal(next[1].review,'')
  assert.deepEqual(next[2],three)
  assert.equal((await register(a,book,[],[three])).retry.matched,0)
  assert.deepEqual(a.rows(),next)
  await register(a,book,[{...better,slot:3}],[three])
  assert.deepEqual(a.rows(),next)
  changeProblem(a,three.key,{edit:base})
  await register(a,book,[{...better,slot:3,number:14}],[three])
  assert.equal(a.rows()[2].originalIssue,manual.review)
})

const guides=[{shortTitle:'런던',lines:[{id:'LD2',label:'중앙',moves:['d4','d5','Nf3','Nf6']}]}]
const at=new Date(2026,11,31,17).getTime()
const prior={LD2:{saved:true,rounds:4,total:4,correct:2,missed:[1,2]}}
const round=roundEntry('LD2',{questions:[0,2],missed:[0],done:true})

test('legacy practice is undated and rounds merge across devices without clearing other-side mistakes',() => {
  assert.deepEqual(legacyPractice(JSON.stringify(prior),guides),prior)
  const pc=patchFields(emptyIndex(),{'legacy:pc':prior,'round:pc':round,'view:LD2:2026-12-31':true},at)
  const phone=patchFields(emptyIndex(),{'saved:LD2':false,'round:phone':{id:'LD2',questions:[0],missed:[]},'view:LD2:2026-12-31':true},at+2000)
  const fields=mergeFields(mergeFields(pc.fields,phone.fields),pc.fields)
  assert.equal(validOpeningLog(fields),true)
  const history=openingHistory(fields,guides)
  assert.equal(history.legacy,4)
  assert.equal(history.events.length,3)
  assert.deepEqual(history.progress.LD2,{saved:false,rounds:6,total:1,correct:1,missed:[1]})
  assert.equal(validOpeningLog({'round:x':{at,value:{...round,missed:[3]}}}),false)
  assert.equal(validOpeningLog({'round:x':{at,value:{...round,id:'__proto__'}}}),false)
  assert.equal(validOpeningLog({'view:LD2:bad':{at,value:true}}),false)
})

test('opening log is a separate private file and simultaneous rounds survive repeated Drive sync',async () => {
  const files=new Map()
  function drive() {
    return {
      versions:new Map(),
      async privateFiles(...tags){return [...files.values()].filter(f=>tags.includes(f.appProperties.chessPrivate))},
      async download(id){return new Response(files.get(id).data)},
      async savePrivate(tag,data,props){
        const item={id:props.device,appProperties:{chessPrivate:tag,...props},version:'1',data}
        files.set(item.id,item)
        return item
      },
      async replace(id,data){
        const file=files.get(id)
        file.version=String(Number(file.version)+1)
        file.data=data
        return file
      },
    }
  }
  const a=client('pc'),b=client('phone'),d1=drive(),d2=drive()
  recordOpening(a,'legacy:pc',prior)
  recordOpening(a,'round:pc',round)
  recordOpening(b,'round:phone',round)
  await syncBank(a,d1)
  await syncBank(b,d2)
  await syncBank(a,d1)
  recordOpening(a,'saved:LD2',false)
  await syncBank(a,d1)
  await syncBank(b,d2)
  assert.equal(files.size,2)
  assert.equal(files.get('pc').appProperties.chessPrivate,'opening-log-v1')
  const inspect = c=>openingHistory(c.state.openingLog.fields,guides)
  assert.deepEqual(inspect(a),inspect(b))
  assert.equal(inspect(a).progress.LD2.rounds,6)
  assert.equal(inspect(b).progress.LD2.saved,false)
  assert.deepEqual(b.state.openingLog.dirty,[])
})

test('calendar aggregates all four sources, excludes reveals from accuracy and keeps month boundaries',async () => {
  const a=client()
  await register(a,book,[base,issue,manual])
  const key=a.rows()[0].key
  const nextMonth=new Date(2027,0,1,10).getTime()
  const log=patchFields(emptyIndex(),{[key+':try:a']:'wrong',[key+':try:b']:'right',[key+':try:c']:'revealed'},at)
  const fields=patchFields(log,{[key+':try:d']:'right'},nextMonth).fields
  const quiz=patchFields(book,{'quiz:2:q':{prompt:'Test'},'answer:2:q:a':true,
    'activity:2026-12-31:pc':{seconds:60,pages:[2,3]},'activity:2026-12-31:phone':{seconds:80,pages:[3,4]}},at)
  const bank=bankActivity([book],a.state.workbooks.fields,fields)
  const events=openingHistory(patchFields(emptyIndex(),{'legacy:pc':prior,'round:x':round,'view:LD2:2026-12-31':true},at).fields,guides).events
  const stats=monthStats([quiz],'2026-12',bank,events)
  assert.equal(stats.seconds,140)
  assert.equal(stats.pages,3)
  assert.equal(stats.solved,1)
  assert.equal(stats.correct,1)
  assert.deepEqual([stats.wins,stats.bank,stats.revealed],[1,2,1])
  assert.deepEqual([stats.rounds,stats.first,stats.moves,stats.views],[1,1,2,1])
  assert.equal(stats.activity.length,7)
  assert.equal(stats.activity.find(e=>e.type==='review').id,'q')
  assert.equal(stats.activity.find(e=>e.type==='reading').pages.size,3)
  const later=monthStats([quiz],'2027-01',bank,events)
  assert.equal(later.days[dayKey(new Date(nextMonth))].bank,1)
  assert.equal(later.activity.length,1)
})
