import { useState } from 'react'
import { Check, Search } from 'lucide-react'

export function BookSelection({ rows, selected, choose }) {
  const [query, search] = useState('')
  const q = query.trim().toLowerCase()
  const visible = rows.filter(row => [row.title, row.detail, row.original].join(' ').toLowerCase().includes(q))
  const available = visible.filter(row => !row.disabled)
  const checked = available.filter(row => selected.has(row.id)).length
  const all = !!available.length && checked === available.length
  function toggle(items, add) {
    const next = new Set(selected)
    for (const row of items) {
      if (add) next.add(row.id)
      else next.delete(row.id)
    }
    choose(next)
  }
  return <div className="book-selection">
    {(rows.length > 6 || query) && <div className="shelf-search">
      <Search size={16} /><input type="search" placeholder="책 검색" aria-label="목록에서 책 검색"
        value={query} onChange={event => search(event.target.value)} />
    </div>}
    <div className="selection-head">
      <label><input type="checkbox" checked={all} disabled={!available.length}
        ref={node => { if (node) node.indeterminate = checked > 0 && !all }}
        onChange={() => toggle(available, !all)} />{q ? '검색 결과 전체 선택' : '전체 선택'}</label>
      <span>{selected.size}권 선택</span>
    </div>
    <div className="selection-scroll">
      {!visible.length && <p>해당하는 책이 없어요.</p>}
      {visible.map(row => <label key={row.id} className={row.disabled ? 'saved' : ''}>
        {row.disabled ? <Check size={18} /> : <input type="checkbox" aria-label={row.title}
          checked={selected.has(row.id)} onChange={event => toggle([row], event.target.checked)} />}
        <span>{row.title}{row.original && row.title !== row.original && <small>{row.original}</small>}</span>
        {row.detail && <small>{row.detail}</small>}
      </label>)}
    </div>
  </div>
}
