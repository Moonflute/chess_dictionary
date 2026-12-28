import { useRef, useState } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight, Download, Upload } from 'lucide-react'
import { entriesFor, titleOf } from '../reader/study'
import { Tool } from '../reader/controls'
import { monthStats, dayKey } from './records'
import { backup, restore } from './backup'

const duration = s => s < 60 ? s + '초' : (s >= 3600 ? Math.floor(s/3600) + '시간 ' : '') + Math.floor((s%3600)/60) + '분'
const details = day => day ? duration(day.seconds) + ' · ' + day.pages.size + '쪽 · 복습 ' + day.solved + '회' : '학습 기록 없음'

function Backup({ books, shelf }) {
  const input = useRef(null)
  const [message, report] = useState('')
  function download() {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([JSON.stringify(backup(books))], { type: 'application/json' }))
    link.download = 'Chess-Study-' + dayKey(new Date()) + '.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href),1000)
  }
  async function upload(file) {
    if (!file) return
    try {
      const { matched, skipped } = await restore(shelf, JSON.parse(await file.text()))
      report(matched + '권의 기록을 합쳤어요.' + (skipped ? ' 같은 PDF가 없는 ' + skipped + '권은 건너뛰었어요.' : ''))
    } catch { report('백업을 불러오지 못했어요. 파일 형식과 저장 공간을 확인하세요.') }
  }
  return <div className="study-card">
    <h2>독서 기록 백업</h2>
    <p>PDF는 제외하고 필기와 메모, 기보, 복습 문제, 통계를 JSON으로 저장해요. 개인 기록이 담긴 파일을 안전하게 보관하세요.</p>
    <div className="modal-actions">
      <button className="quiet-btn" onClick={download}><Download size={17} />백업 저장</button>
      <button className="quiet-btn" onClick={() => input.current.click()}><Upload size={17} />기록 합치기</button>
      <input type="file" hidden accept=".json" ref={input} onChange={e => { upload(e.target.files[0]); e.target.value = '' }} />
    </div>
    <p>현재 서재에 있는 같은 책끼리 항목별로 더 최근 기록을 유지합니다.</p>
    {message && <p role="status">{message}</p>}
  </div>
}

function Calendar({ month, days, change }) {
  const [year,m] = month.split('-').map(Number)
  const [picked, select] = useState('')
  const first = new Date(year,m-1,1)
  const count = new Date(year,m,0).getDate()
  const shift = delta => change(dayKey(new Date(year,m-1+delta,1)).slice(0,7))
  return <section className="study-card">
    <div className="month-bar">
      <Tool icon={ChevronLeft} label="이전 달" onClick={() => shift(-1)} />
      <h2>{year}년 {m}월</h2>
      <Tool icon={ChevronRight} label="다음 달" onClick={() => shift(1)} disabled={month >= dayKey(new Date()).slice(0,7)} />
    </div>
    <div className="learn-calendar">
      {[...'일월화수목금토'].map(s => <span key={s}>{s}</span>)}
      {Array.from({ length: count }, (_, i) => {
        const day = month + '-' + String(i+1).padStart(2,'0')
        const record = days[day]
        return <button key={day} aria-label={day + ' ' + details(record)} aria-pressed={picked === day}
          data-level={record ? 1 + Number(record.seconds >= 600) + Number(record.seconds >= 1800) : 0}
          style={!i ? { gridColumnStart: first.getDay()+1 } : {}} onClick={() => select(day)}>{i+1}</button>
      })}
    </div>
    <p role="status">{picked ? Number(picked.slice(-2)) + '일 · ' + details(days[picked]) : '날짜를 누르면 그날의 독서와 복습 기록이 보여요.'}</p>
  </section>
}

export default function Stats({ shelf, source }) {
  const books = shelf.library()
  const [month, change] = useState(() => dayKey(new Date()).slice(0,7))
  const [filter, choose] = useState('notes')
  const { days, pages, seconds, correct, solved } = monthStats(books, month)
  const items = books.flatMap(book => entriesFor(book).map(row => ({ ...row, book })))
  const rows = items.filter(row => filter === 'notes' ? row.notes.length || row.memo : filter === 'ink' ? row.ink : row.mark || row.board?.base)
  return <main className="library-view learn-view">
    <div className="shelf-content">
      <h1>학습 통계</h1>
      <div className="stat-strip">
        {[[Object.keys(days).length + '일','학습일'],[duration(seconds),'독서 시간'],[pages + '쪽','읽은 페이지'],
          [solved + '회','복습 횟수'],[solved ? Math.round(correct/solved*100)+'%' : '—','정답률']].map(([n,name]) =>
          <div key={name}><span>{name}</span><b>{n}</b></div>)}
      </div>
      <div className="stats-grid">
        <div>
          <Calendar key={month} month={month} days={days} change={change} />
          <p className="stat-note">같은 페이지는 월 1회 집계해요. 다른 탭을 보거나 90초 동안 조작이 없으면 독서 시간 측정이 멈춰요.</p>
          <Backup shelf={shelf} books={books} />
        </div>
        <section className="study-card">
          <h2>서재 전체 기록</h2>
          <div className="learn-switch">
            {[['notes','메모'],['ink','필기'],['mark','중요 위치']].map(([f,label]) =>
              <button key={f} aria-pressed={filter === f} onClick={() => choose(f)}>{label}</button>)}
          </div>
          {!rows.length && <p>책에 남긴 {filter === 'notes' ? '메모가' : filter === 'ink' ? '필기가' : '북마크와 기준 위치가'} 이곳에 모여요.</p>}
          {rows.map(row => <div className="study-row" key={row.book.id + '/' + row.page}>
            <button className="study-item" onClick={() => source(row.book.id,row.page)}>
              <small>{titleOf(row.book)} · {row.page}쪽 <ArrowUpRight size={14} /></small>
              {filter === 'notes' ? [row.memo, ...row.notes.map(n => n.text)].filter(Boolean).map((t,i) => <span key={i}>{t}</span>) :
                filter === 'ink' ? <span>필기 {row.ink}개</span> : <span>{[row.mark && '북마크',row.board?.base && '기준 위치'].filter(Boolean).join(' · ')}</span>}
            </button>
          </div>)}
        </section>
      </div>
    </div>
  </main>
}
