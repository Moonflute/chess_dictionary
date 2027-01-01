import { useState } from 'react'
import { ArrowLeft, ArrowRight, Check, ChevronRight, RefreshCw, ScanLine } from 'lucide-react'
import ImportBook from './ImportBook'
import Problem from './Problem'
import { changeProblem, selfCheck } from './store'
import { conversionReport } from './management'

const fmt = n => n.toLocaleString('ko-KR')
const date = at => new Date(at).toLocaleDateString('ko-KR')
const percent = summary => summary.rate === null ? '—' : summary.rate+'%'

function Summary({ rows }) {
  const report = conversionReport(rows)
  const parts = [
    ['자동 인식',report.recognized,'ok'],['직접 수정',report.corrected,'fixed'],
    ['직접 채점',report.manual,'manual'],['검토 필요',report.review,'issue'],
  ]
  return <section className="study-card conversion-summary">
    <div><h2>자동 인식률 <b>{percent(report)}</b></h2>
      <span>{fmt(report.total)}문제 중 {fmt(report.recognized)}개</span></div>
    <div aria-hidden="true" className="conversion-meter">
      {parts.map(([,n,id]) => n>0 && <i key={id} className={id} style={{flex:n}} />)}
    </div>
    <div className="conversion-counts">
      {parts.map(([title,n,id]) => <span key={id}><i className={id} />{title}<strong>{fmt(n)}</strong></span>)}
    </div>
    <p>등록된 문제 중 기물과 정답 수순을 자동으로 검증한 비율이에요. 찾지 못한 판과 삭제한 문제는 집계에서 빠져요.</p>
  </section>
}

function Selection({ rows, preview, retry, available }) {
  const [selected,select] = useState(new Set())
  const [limit,show] = useState(30)
  const checked = rows.filter(r => selected.has(r.key))
  const all = checked.length === rows.length
  if (!rows.length) return <div className="conversion-clear"><Check size={18} />이 분류에 남은 문제가 없어요.</div>
  return <>
    <div className="conversion-tools">
      <label><input type="checkbox" checked={all} onChange={() => select(new Set(all ? [] : rows.map(r => r.key)))} />
        전체 선택 <small>{fmt(checked.length)} / {fmt(rows.length)}</small></label>
      <button className="forest-btn" disabled={!available}
        onClick={() => retry(checked.length ? checked : rows)}><RefreshCw size={15} />
        {checked.length ? '선택 '+fmt(checked.length)+'개 재처리' : '목록 전체 재처리'}</button>
    </div>
    <div className="bank-list">
      {rows.slice(0,limit).map(row => <div className="conversion-row" key={row.key}>
        <label><input type="checkbox" aria-label={'#'+row.number+' 선택'} checked={selected.has(row.key)}
          onChange={() => {
            const next = new Set(selected)
            if (next.has(row.key)) next.delete(row.key)
            else next.add(row.key)
            select(next)
          }} /></label>
        <button onClick={() => preview(row.key)}>
          <span><strong>#{row.number}</strong> {row.page}쪽 {row.answerPage && '· 해답 '+row.answerPage+'쪽'}
            <small>{row.id}</small></span>
          <span className={'bank-badge '+(selfCheck(row)?'manual':'review')}>{selfCheck(row) ? '스캔 해답' : row.review}</span>
          <ChevronRight size={17} />
        </button>
      </div>)}
    </div>
    {limit<rows.length && <button className="quiet-btn wide" onClick={() => show(limit+30)}>더 보기 · {fmt(rows.length-limit)}개 남음</button>}
  </>
}

function BookReport({ rows, shelf, bookId, open, preview }) {
  const report = conversionReport(rows)
  const [filter,choose] = useState('review')
  const [job,start] = useState(null)
  const entry = shelf.state.workbooks.fields[bookId]
  const book = shelf.find(bookId) || shelf.library().find(b => b.hash === bookId)
  const list = rows.filter(r => filter === 'manual' ? selfCheck(r) :
    r.review && !selfCheck(r) && (filter==='review' || filter===r.review))
  const retry = entry?.value.retry
  return <>
    <div className="conversion-actions">
      <span>{entry && date(entry.at)} {retry ? '· '+fmt(retry.requested)+'개 재처리 · 자동 전환 '+fmt(retry.recovered)+'개' : '· 전체 변환'}</span>
      <div><button className="quiet-btn" disabled={!book} onClick={() => start({})}>전체 다시 변환</button>
        <button className="quiet-btn" onClick={() => open(bookId)}>문제 보기<ArrowRight size={15} /></button></div>
    </div>
    {!book && <p className="stat-note">재처리하려면 서재에서 같은 PDF를 다시 연결하세요.</p>}
    <div className="learn-switch conversion-reasons" aria-label="검토 항목">
      {[['review',report.review],['manual',report.manual],...report.reasons].map(([reason,count]) =>
        <button key={reason} aria-pressed={filter===reason} onClick={() => choose(reason)}>
          {reason==='review'?'검토 필요':reason==='manual'?'직접 채점':reason} {fmt(count)}
        </button>)}
    </div>
    <Selection key={filter} rows={list} available={!!book} preview={preview} retry={targets => start({targets})} />
    {job && <ImportBook shelf={shelf} book={book} targets={job.targets} close={() => start(null)} showBank={open} />}
  </>
}

export default function Conversions({ shelf, rows, initialBook, open, source, analyze, labels }) {
  const [bookId,select] = useState(initialBook)
  const [key,preview] = useState('')
  const groups = new Map()
  for (const row of rows) {
    if (!groups.has(row.bookId)) groups.set(row.bookId,[])
    groups.get(row.bookId).push(row)
  }
  const books = [...groups].sort(([a],[b]) => shelf.state.workbooks.fields[b].at-shelf.state.workbooks.fields[a].at)
  const group = groups.get(bookId)
  const current = key && rows.find(r => r.key===key)
  function change(id) {
    select(id)
    window.scrollTo(0,0)
  }
  return <div className="conversion-view">
    <div className="conversion-top">
      <button className="quiet-btn" onClick={() => group ? change('') : open('')}>
        <ArrowLeft size={16} />{group ? '전체 문제집' : '문제은행'}</button>
      <h1>변환 관리</h1>
    </div>
    {group && <h2 className="conversion-name">{group[0].title}</h2>}
    <Summary rows={group || rows} />
    {group ? <BookReport key={bookId} rows={group} shelf={shelf} bookId={bookId} open={open} preview={preview} /> :
      <><h2 className="conversion-name">문제집 {books.length}권</h2>
        <div className="bank-list">{books.map(([id,items]) => {
          const info = conversionReport(items)
          return <button className="conversion-book" key={id} onClick={() => change(id)}>
            <ScanLine size={22} />
            <span><strong>{items[0].title}</strong>
              <small>{fmt(info.total)}문제 · 검토 필요 {fmt(info.review)}개 · 직접 채점 {fmt(info.manual)}개</small>
            </span><b>{percent(info)}</b><ChevronRight size={17} />
          </button>
        })}</div></>}
    {current && <Problem key={key} shelf={shelf} row={current} labels={labels} source={source} analyze={analyze}
      change={patch => changeProblem(shelf,key,patch)} close={() => preview('')} />}
  </div>
}
