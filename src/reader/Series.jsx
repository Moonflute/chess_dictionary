import { useState } from 'react'
import { ChevronDown, LibraryBig, Pencil, Plus } from 'lucide-react'
import { BookSelection } from './BookSelection'
import { Modal } from './controls'
import { groupBooks, seriesKey, seriesOf } from './organization'
import { lastRead, titleOf, valueOf } from './study'

export function SeriesName({ value, change, groups }) {
  return <label>시리즈 이름<input list="known-series" maxLength={120} placeholder="Winning Chess"
    value={value} onChange={event => change(event.target.value)} />
    <datalist id="known-series">{groups.filter(group => group.name).map(group =>
      <option key={group.key} value={group.name} />)}</datalist>
  </label>
}

function SeriesEditor({ group, groups, books, shelf, close }) {
  const [name, change] = useState(group?.name || '')
  const [selected, choose] = useState(() => new Set(group?.books.map(book => book.id)))
  const rows = books.map(book => ({
    id: book.id, title: titleOf(book), original: book.name, detail: seriesOf(book).name,
  }))
  const key = seriesKey(name)
  const existing = groups.find(item => item.key && item.key === key && item.key !== group?.key)
  function save() {
    const edits = []
    for (const book of books) {
      const old = seriesOf(book)
      const wasMember = group && seriesKey(old.name) === group.key
      if (selected.has(book.id)) {
        const nextName = existing?.name || name.trim()
        if (nextName !== old.name) edits.push([book, { series: { name: nextName, volume: wasMember ? old.volume : 0 } }])
      } else if (wasMember) edits.push([book, { series: { name: '', volume: 0 } }])
    }
    shelf.organize(edits)
    close()
  }
  return <Modal title={group ? '시리즈 편집' : '시리즈 만들기'} className="selection-dialog" close={close}>
    <SeriesName value={name} change={change} groups={groups} />
    <p>{existing ? '이미 있는 시리즈에 선택한 책을 합쳐요.' : '선택한 책을 이 시리즈로 옮겨요. 권 번호는 각 책의 관리 메뉴에서 바꿀 수 있어요.'}</p>
    <BookSelection rows={rows} selected={selected} choose={choose} />
    <div className="modal-actions">
      <button className="quiet-btn" onClick={close}>취소</button>
      <button className="forest-btn" disabled={!key || (!group && !selected.size)} onClick={save}>
        {group && !selected.size ? '시리즈만 해제' : selected.size + '권 묶기'}
      </button>
    </div>
  </Modal>
}

export default function Series({ shelf, books, filtered, renderBook, searching }) {
  const [edit, setEdit] = useState(null)
  const groups = groupBooks(books.filter(book => !valueOf(book, 'hidden')))
  const visible = groupBooks(filtered)
  return <div className="series-list">
    <div className="series-tools">
      <span>시리즈 {visible.filter(group => group.key).length}개</span>
      <button className="quiet-btn" onClick={() => setEdit('new')}><Plus size={16} />시리즈 만들기</button>
    </div>
    {visible.map(group => {
      const original = groups.find(item => item.key === group.key)
      const read = group.books.filter(lastRead).length
      return <details className="series-group" key={group.key} open={searching || !group.key}>
        <summary>
          <span className="series-icon"><LibraryBig size={22} /></span>
          <span><strong>{group.name || '시리즈 미지정'}</strong>
            <small>{group.books.length}권 · {read ? '읽은 책 ' + read + '권' : '아직 읽지 않음'}</small></span>
          <ChevronDown size={18} />
        </summary>
        {group.key && original && <button className="series-edit" onClick={() => setEdit(original)}>
          <Pencil size={14} />시리즈 편집
        </button>}
        <div className="book-list list">{group.books.map(renderBook)}</div>
      </details>
    })}
    {edit && <SeriesEditor group={edit === 'new' ? null : edit} books={books.filter(book => !valueOf(book, 'hidden'))}
      groups={groups} shelf={shelf} close={() => setEdit(null)} />}
  </div>
}
