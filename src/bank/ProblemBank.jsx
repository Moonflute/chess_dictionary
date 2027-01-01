import { useMemo, useState } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight, LibraryBig, Puzzle, ScanLine, Search, Shuffle, Star } from 'lucide-react'
import { Modal, Tool } from '../reader/controls'
import { changeProblem, levels, problems, selfCheck } from './store'
import Problem from './Problem'
import Conversions from './Conversions'
import './bank.css'

const labels = { all:'전체', new:'미풀이', wrong:'오답', right:'정답', revealed:'정답 열람', star:'즐겨찾기', manual:'직접 채점', review:'검토 필요' }
const pageSize = 30
const format = n => n.toLocaleString('ko-KR')
const stateOf = row => row.review && row.status==='new' ? (selfCheck(row) ? 'manual' : 'review') : row.status
const choose = rows => rows[Math.floor(Math.random()*rows.length)]
const initial = { book:'', level:'', topic:'', query:'', state:'all', page:0 }

function ProblemList({ shelf, rows, initialBook, initialProblem, manage, source, analyze }) {
  const [filters,set] = useState({ ...initial, book:initialBook })
  const [key,open] = useState(initialProblem)
  const update = patch => set({ ...filters,page:0,...patch })
  const { book, level, topic, query, state, page } = filters
  const books = new Map(rows.map(r => [r.bookId,r.title]))
  const topics = [...new Set(rows.map(r => r.topic))].sort((a,b) => a.localeCompare(b,'ko'))
  const q = query.toLowerCase().trim()
  const found = rows.filter(r => (!book || r.bookId === book) && (!level || r.level === level) &&
    (!topic || r.topic === topic) && (!q || [r.id,r.title,'#'+r.number,r.topic,r.note].some(v => v.toLowerCase().includes(q))))
  function match(row,type) {
    if (type==='star') return row.star
    if (type==='manual') return selfCheck(row)
    if (type==='review') return row.review && !selfCheck(row)
    if (type==='new') return row.status==='new' && (!row.review || selfCheck(row))
    return type==='all' || row.status===type
  }
  const list = found.filter(r => match(r,state))
  const playable = list.filter(r => !r.review || selfCheck(r))
  const pages = Math.ceil(list.length/pageSize)
  const index = Math.max(0,Math.min(page,pages-1))
  const current = key && rows.find(r => r.key === key)
  const pool = playable.filter(r => r.key !== key)
  const next = current && (pool.find(r => r.order > current.order) || pool[0])
  const star = r => changeProblem(shelf,r.key,{ star:!r.star })
  function go(page) {
    update({ page })
    window.scrollTo(0,0)
  }

  return <>
    <div className="bank-heading">
      <div><h1>문제은행</h1><p>{books.size}권에서 모은 {format(rows.length)}문제</p></div>
      <div>
        <button className="quiet-btn" onClick={() => manage(book)}><ScanLine size={16} />변환 관리</button>
        <button className="quiet-btn" disabled={!playable.length} onClick={() => open(choose(playable).key)}><Shuffle size={16} />무작위</button>
        <button className="forest-btn" disabled={!playable.length} onClick={() => open((playable.find(r => r.status==='new') || playable[0]).key)}>문제 풀기<ArrowRight size={16} /></button>
      </div>
    </div>
    <div className="bank-filters">
      <label className="shelf-search"><Search size={17} /><input type="search" aria-label="문제 검색" value={query}
        onChange={e => update({ query:e.target.value })} placeholder="ID, 문제 번호, 책, 메모 검색" /></label>
      <select aria-label="문제집" value={book} onChange={e => update({ book:e.target.value })}>
        <option value="">모든 책</option>
        {[...books].map(([id,title]) => <option key={id} value={id}>{title}</option>)}
      </select>
      <select aria-label="문제 유형" value={topic} onChange={e => update({ topic:e.target.value })}>
        <option value="">모든 유형</option>{topics.map(v => <option key={v}>{v}</option>)}
      </select>
      <select aria-label="난이도" value={level} onChange={e => update({ level:e.target.value })}>
        <option value="">모든 난이도</option>{levels.map(v => <option key={v}>{v}</option>)}
      </select>
    </div>
    <div className="learn-switch bank-states">
      {Object.entries(labels).map(([k,label]) => <button key={k} aria-pressed={k===state} onClick={() => update({ state:k })}>
        {label} {format(found.filter(r => match(r,k)).length)}</button>)}
    </div>
    {list.length ? <div className="bank-list">
      {list.slice(index*pageSize,(index+1)*pageSize).map(r =>
        <div className="bank-item" key={r.key}>
          <button onClick={() => open(r.key)}>
            <span className="bank-number">#{r.number}<small>{r.id}</small></span>
            <span className="bank-title"><strong>{r.topic} · {r.fen.split(' ')[1]==='b'?'흑':'백'} 차례</strong>
              <small>{r.correction && r.correction+' · '}{r.review && !selfCheck(r) && r.review+' · '}{r.title} · {r.page}쪽</small></span>
            <span className="bank-level">{r.level}</span>
            <span className={'bank-badge '+stateOf(r)}>{labels[stateOf(r)]}</span>
          </button>
          <Tool label={'#'+r.number+' 즐겨찾기'} icon={Star} aria-pressed={r.star} onClick={() => star(r)} />
        </div>)}
    </div> : <div className="shelf-empty"><p>조건에 맞는 문제가 없어요.</p>
      <button className="quiet-btn" onClick={() => set(initial)}>필터 초기화</button></div>}
    {pages>1 && <div className="bank-pages">
      <Tool icon={ChevronLeft} label="이전 목록" disabled={!index} onClick={() => go(index-1)} />
      {index+1} / {pages}
      <Tool icon={ChevronRight} label="다음 목록" disabled={index+1>=pages} onClick={() => go(index+1)} />
    </div>}
    {current && <Problem key={key} shelf={shelf} row={current} labels={labels} source={source} analyze={analyze}
      change={patch => changeProblem(shelf,key,patch)} close={() => open('')}
      next={next && (() => open(next.key))} shuffle={pool.length ? () => open(choose(pool).key) : null} />}
    {key && !current && <Modal title="문제를 찾을 수 없어요" close={() => open('')}><p>다른 기기에서 삭제한 문제인지 확인하세요.</p></Modal>}
  </>
}

export default function ProblemBank({ shelf, initialBook, initialProblem, management, source, library, analyze }) {
  const [view,show] = useState({ book:initialBook, management, key:initialProblem })
  function switchView(book,management) {
    show({book,management,key:''})
    window.scrollTo(0,0)
  }
  const { workbooks,problemLog,books } = shelf.state
  const rows = useMemo(() => problems(workbooks.fields,problemLog.fields,books)
    .map((r,order) => ({ ...r,order })),[workbooks.fields,problemLog.fields,books])
  return <main className="library-view bank-view"><div className="shelf-content">
    {rows.length ? view.management
      ? <Conversions shelf={shelf} rows={rows} initialBook={view.book} labels={labels} source={source} analyze={analyze}
          open={id => switchView(id,false)} />
      : <ProblemList shelf={shelf} rows={rows} initialBook={view.book} initialProblem={view.key} source={source}
          analyze={analyze} manage={id => switchView(id,true)} />
      : <><h1>문제은행</h1><div className="bank-empty">
        <Puzzle size={38} strokeWidth={1.5} />
        <h2>책 속 문제를 한곳에서 풀어보세요</h2>
        <p>서재에서 책 옆의 <b>⋯ → 문제집으로 변환</b>을 누르세요.<br />변환한 뒤에는 PDF를 열지 않고도 풀 수 있어요.</p>
        <button className="forest-btn" onClick={library}><LibraryBig size={18} />서재에서 책 고르기</button>
      </div></>}
  </div></main>
}
