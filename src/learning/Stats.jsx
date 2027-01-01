import { createElement, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, BookOpen, ChevronLeft, ChevronRight, Download, Puzzle, RotateCcw, Swords, Upload } from 'lucide-react'
import { entriesFor, titleOf } from '../reader/study'
import { Tool } from '../reader/controls'
import { monthStats, dayKey } from './records'
import { bankActivity } from './activity'
import { backup, restore } from './backup'

const duration = s => s < 60 ? s + '초' : (s >= 3600 ? Math.floor(s/3600) + '시간 ' : '') + Math.floor((s%3600)/60) + '분'
const ratio = (n,total) => total ? Math.round(100*n/total)+'%' : '—'
const types = { all:'전체',reading:'독서',bank:'문제은행',opening:'오프닝',review:'복습' }
const icons = { reading:BookOpen,bank:Puzzle,opening:Swords,review:RotateCcw }
const details = day => day ? [
  day.pages.size || day.seconds ? '독서 '+duration(day.seconds)+' · '+day.pages.size+'쪽' : '',
  day.bank && '문제풀이 '+day.bank+'회', day.revealed && '정답 열람 '+day.revealed+'회',
  day.views && '해설 '+day.views+'개', day.rounds && '오프닝 연습 '+day.rounds+'회', day.solved && '복습 '+day.solved+'회',
].filter(Boolean).join(' · ') : '학습 기록 없음'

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
    <p>필기와 메모, 기보, 복습 문제와 독서 통계를 JSON으로 저장해요. PDF 원본과 문제은행, 오프닝 기록은 제외돼요.</p>
    <div className="modal-actions">
      <button className="quiet-btn" onClick={download}><Download size={17} />백업 저장</button>
      <button className="quiet-btn" onClick={() => input.current.click()}><Upload size={17} />기록 합치기</button>
      <input type="file" hidden accept=".json" ref={input} onChange={e => { upload(e.target.files[0]); e.target.value = '' }} />
    </div>
    <p>현재 서재에 있는 같은 책끼리 항목별로 더 최근 기록을 유지합니다.</p>
    {message && <p role="status">{message}</p>}
  </div>
}

function Calendar({ month, days, picked, select }) {
  const [year,m] = month.split('-').map(Number)
  const first = new Date(year,m-1,1)
  const count = new Date(year,m,0).getDate()
  const today = dayKey(new Date())
  return <section className="study-card">
    <div className="month-bar">
      <h2>학습 달력</h2>
      <span>{Object.keys(days).length}일 학습</span>
    </div>
    <div className="learn-calendar">
      {[...'일월화수목금토'].map(s => <span key={s}>{s}</span>)}
      {Array.from({ length: count }, (_, i) => {
        const day = month + '-' + String(i+1).padStart(2,'0')
        const record = days[day]
        const actions = record && record.bank+record.solved+record.rounds+record.views
        return <button key={day} aria-label={day + ' ' + details(record)} aria-pressed={picked === day}
          aria-current={today===day ? 'date' : undefined} disabled={day>today}
          data-level={record ? 1 + Number(record.seconds>=600 || actions>=5) + Number(record.seconds>=1800 || actions>=15) : 0}
          style={!i ? { gridColumnStart:first.getDay()+1 } : {}} onClick={() => select(picked===day?'':day)}>{i+1}</button>
      })}
    </div>
    <p role="status">{picked ? Number(picked.slice(-2))+'일 · '+details(days[picked]) : '날짜를 누르면 그날의 기록만 모아 볼 수 있어요.'}</p>
  </section>
}

function ActivityRow({ item, source, problem, review, study }) {
  const { type, title, bookId, page, id, value } = item
  const Icon = icons[type]
  let caption, name = title, jump
  if (type==='reading') {
    caption = duration(item.seconds)+' · '+item.pages.size+'쪽 읽음 · '+page+'쪽 열기'
    jump = () => source(bookId,page)
  } else if (type==='bank') {
    name = '#'+item.number+' · '+title
    caption = ({right:'정답',wrong:'오답',revealed:'정답 열람'})[value]+' · '+item.code
    jump = () => problem(bookId,id)
  } else if (type==='review') {
    name = item.prompt || title
    caption = (value?'정답':'오답')+' · '+(item.prompt ? title+' · ':'')+page+'쪽'
    jump = () => id ? review(id) : source(bookId,page)
  } else {
    caption = item.total ? '연습 완료 · 첫 시도 정답 '+item.correct+' / '+item.total+'수' : '해설 열람'
    jump = () => study(item.line)
  }
  return <button className="activity-link" onClick={jump}>
    <Icon size={17} /><span><small>{types[type]} · {Number(item.day.slice(5,7))}월 {Number(item.day.slice(-2))}일</small>
      <strong>{name}</strong><small>{caption}</small></span><ChevronRight size={16} />
  </button>
}

function Timeline({ rows, picked, clear, ...links }) {
  const [type,filter] = useState('all')
  const [limit,show] = useState(15)
  const list = rows.filter(r => (!picked || r.day===picked) && (type==='all' || r.type===type))
  return <section className="study-card activity">
    <div className="month-bar">
      <h2>{picked ? Number(picked.slice(-2))+'일 학습 기록' : '월간 학습 기록'}</h2>
      {picked && <button className="source-link" onClick={clear}>한 달 전체</button>}
    </div>
    <div className="learn-switch">
      {Object.entries(types).map(([key,name]) => <button key={key} aria-pressed={type===key}
        onClick={() => { filter(key); show(15) }}>{name}</button>)}
    </div>
    <div className="activity-scroll">
      {!list.length && <p>이 기간에 해당하는 기록이 없어요.</p>}
      {list.slice(0,limit).map(item => <ActivityRow key={item.key} item={item} {...links} />)}
      {limit<list.length && <button className="quiet-btn wide" onClick={() => show(limit+30)}>기록 더 보기 · {list.length-limit}개 남음</button>}
    </div>
  </section>
}

function Monthly({ stats }) {
  const { seconds,pages,solved,correct,bank,wins,revealed,rounds,views,moves,first } = stats
  const metrics = [
    ['독서',duration(seconds),pages+'쪽 읽음',BookOpen],
    ['문제은행',bank+'회', '정답 '+wins+' · 오답 '+(bank-wins)+' · 정답률 '+ratio(wins,bank),Puzzle],
    ['오프닝 연습',rounds+'회','첫 시도 정답 '+first+' / '+moves+'수',Swords],
    ['내 문제 복습',solved+'회','정답 '+correct+' · 정답률 '+ratio(correct,solved),RotateCcw],
  ]
  return <div className="stat-strip monthly">
    {metrics.map(([title,value,info,glyph]) => <div key={title}>
      <span>{createElement(glyph,{size:16})}{title}</span><b>{value}</b><small>{info}</small>
      {title==='문제은행' && <small>정답 열람 {revealed}회</small>}
      {title==='오프닝 연습' && <small>해설 열람 {views}회</small>}
    </div>)}
  </div>
}

function Archive({ books, source, openings, guides, study }) {
  const [filter, choose] = useState('notes')
  const items = books.flatMap(book => entriesFor(book).map(row => ({ ...row, book })))
  const rows = items.filter(row => filter === 'notes' ? row.notes.length || row.memo : filter === 'ink' ? row.ink : row.mark || row.board?.base)
  const lines = (guides || []).flatMap(g => g.lines.map(line => ({ line, family:g.shortTitle,record:openings.progress[line.id] })))
    .filter(({record}) => record?.saved || record?.rounds).sort((a,b) => (b.record.rounds||0)-(a.record.rounds||0))
  const total = Object.values(openings.progress).reduce((sum,row) => sum+(row.rounds || 0),0)
  return <section className="study-card activity">
    <h2>전체 학습 보관함</h2>
    <div className="learn-switch">
      {[['notes','메모'],['ink','필기'],['mark','중요 위치'],['openings','오프닝']].map(([f,label]) =>
        <button key={f} aria-pressed={filter===f} onClick={() => choose(f)}>{label}</button>)}
    </div>
    {filter==='openings' ? <>
      <p>누적 연습 {total}회 · 저장한 수순 {lines.filter(r => r.record.saved).length}개</p>
      {!!openings.legacy && <p>날짜가 없는 기존 연습 {openings.legacy}회는 누적 기록에만 포함돼요.</p>}
      {!lines.length && <button className="quiet-btn wide" onClick={() => study()}>오프닝 사전 열기</button>}
      {lines.map(({line,family,record}) => <div className="study-row" key={line.id}>
        <button className="study-item" onClick={() => study(line)}>
          <small>{family} · {record.saved && '저장됨 · '}연습 {record.rounds || 0}회 · 다시 볼 수 {record.missed?.length || 0}개</small>
          <strong>{line.label}<ArrowUpRight size={14} /></strong>
        </button>
      </div>)}
    </> : <>
      {!rows.length && <p>책에 남긴 {filter === 'notes' ? '메모가' : filter === 'ink' ? '필기가' : '북마크와 기준 위치가'} 이곳에 모여요.</p>}
      {rows.map(row => <div className="study-row" key={row.book.id + '/' + row.page}>
        <button className="study-item" onClick={() => source(row.book.id,row.page)}>
          <small>{titleOf(row.book)} · {row.page}쪽 <ArrowUpRight size={14} /></small>
          {filter === 'notes' ? [row.memo, ...row.notes.map(n => n.text)].filter(Boolean).map((t,i) => <span key={i}>{t}</span>) :
            filter === 'ink' ? <span>필기 {row.ink}개</span> : <span>{[row.mark && '북마크',row.board?.base && '기준 위치'].filter(Boolean).join(' · ')}</span>}
        </button>
      </div>)}
    </>}
  </section>
}

export default function Stats({ shelf, openings, ...links }) {
  const books = shelf.library()
  const [month, change] = useState(() => dayKey(new Date()).slice(0,7))
  const [picked, pick] = useState('')
  const [year,m] = month.split('-').map(Number)
  const shift = delta => {
    change(dayKey(new Date(year,m-1+delta,1)).slice(0,7))
    pick('')
  }
  const { workbooks,problemLog,catalog,books:stored } = shelf.state
  const attempts = useMemo(() => bankActivity(stored,workbooks.fields,problemLog.fields),[stored,workbooks.fields,problemLog.fields])
  const stats = monthStats(books,month,attempts,openings.events)
  return <main className="library-view learn-view">
    <div className="shelf-content">
      <div className="statistics-heading"><h1>학습 통계</h1>
        <div className="month-bar">
          <Tool icon={ChevronLeft} label="이전 달" onClick={() => shift(-1)} />
          <h2>{year}년 {m}월</h2>
          <Tool icon={ChevronRight} label="다음 달" onClick={() => shift(1)} disabled={month >= dayKey(new Date()).slice(0,7)} />
        </div>
      </div>
      <Monthly stats={stats} />
      <div className="stats-grid">
        <div>
          <Calendar month={month} days={stats.days} picked={picked} select={pick} />
          <p className="stat-note">독서 쪽수는 월별로 중복을 제외해요. 정답 열람은 문제은행 정답률에 포함되지 않아요. 같은 오프닝 해설은 하루 한 번만 집계해요.</p>
        </div>
        <Timeline key={month} rows={stats.activity} picked={picked} clear={() => pick('')} {...links} />
        <Archive books={books} openings={openings} guides={catalog?.data.guides} {...links} />
        <Backup shelf={shelf} books={books} />
      </div>
    </div>
  </main>
}
