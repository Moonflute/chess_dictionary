import { useContext, useEffect, useState } from 'react'
import { Chess } from 'chess.js'
import { Box, Check, ChevronRight, Grid2X2, Layers, Palette, RotateCcw, Star } from 'lucide-react'
import Board from '../Board'
import { Modal, Tool } from '../reader/controls'
import Piece from './Piece'
import { BoardLook, OpenThemes, SaveCamera } from './context'
import { colorsFor, defaults, homeCamera, readLooks, sameLook, sculptures, styles, surfaces, views, writeLooks } from './looks'
import './appearance.css'

export function ThemeButton({ text = false, onOpen, board = false }) {
  const open = useContext(OpenThemes)
  const launch = () => { onOpen?.(); open() }
  return text ? <button type="button" className="appearance-link" aria-haspopup="dialog" onClick={launch}>
    <Palette size={18} />체스판 꾸미기<ChevronRight size={16} />
  </button> : <Tool icon={Palette} label="체스판 꾸미기" size={19} aria-haspopup="dialog" onClick={launch}>
    {board && <span className="side-label">꾸미기</span>}
  </Tool>
}

function Swatch({ surface }) {
  const { light, dark } = surfaces[surface]
  return <span className="surface-sample" aria-hidden="true" data-surface={surface}>
    {Array.from({ length:8 },(_,i) => {
      const shade = (i + Math.floor(i/4)) % 2
      const palette = surface === 'auto' && i%4<2 ? surfaces.mono : { light,dark }
      return <i key={i} className={'sample-tile'+(shade?' dark':'')}
        style={{ backgroundColor:shade?palette.dark:palette.light }} />
    })}
  </span>
}

function Preview({ look, marked }) {
  const [{ game, last }] = useState(() => {
    const game = new Chess()
    for (const san of 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3'.split(' ')) game.move(san)
    return { game, last:game.move('d6') }
  })
  return <div className="appearance-preview" inert>
    <BoardLook.Provider value={look}>
      <Board sample positionKey={marked} game={game} last={marked ? last : null} initialSelection={marked ? 'f3' : null} />
    </BoardLook.Provider>
  </div>
}

function Details({ look, change }) {
  const colors = colorsFor(look)
  return <div className="appearance-details">
    <div className="appearance-row">
      <label htmlFor="theme-piece-size">기물 크기 <output>{look.size}%</output></label>
      <label><input type="checkbox" checked={look.coordinates} onChange={e => change({coordinates:e.target.checked})} />좌표 표시</label>
      <label><input type="checkbox" checked={look.moveSound} onChange={e => change({moveSound:e.target.checked})} />착수음</label>
    </div>
    <input id="theme-piece-size" type="range" min="75" max="105" aria-label="기물 크기" value={look.size}
      onChange={e => change({ size:Number(e.target.value) })} />
    <div className="appearance-colors">
      {Object.entries({ recent:'마지막 수',target:'이동 가능 칸' }).map(([id,label]) => <div key={id}>
        <label><input type="color" aria-label={label+' 색상'} value={colors[id]}
          onChange={e => change({[id]:e.target.value})} />{label}</label>
        <button type="button" title="테마 기본색" aria-label={label+' 기본색'} disabled={!look[id]}
          onClick={() => change({[id]:''})}><RotateCcw size={14} /></button>
      </div>)}
    </div>
    {look.view==='three' && <div className="camera-settings">
      <div className="appearance-row">
        <strong>3D 시점</strong>
        <button type="button" onClick={()=>change(homeCamera)}><RotateCcw size={14} />시점 복귀</button>
      </div>
      {[['pitch','내려다보는 각도',30,76],['yaw','좌우 회전',-180,180]].map(([key,name,min,max]) =>
        <label key={key}>{name}<input type="range" min={min} max={max} value={look[key]} aria-label={name}
          onChange={e=>change({[key]:Number(e.target.value)})} /><output>{look[key]}°</output></label>)}
    </div>}
  </div>
}

const labelOf = look => surfaces[look.surface].name+' · '+(look.view==='flat' ? styles[look.pieces] : sculptures[look.sculpture])
const favoriteLabel = item => [
  views[item.view], labelOf(item), item.size+'%', item.coordinates ? '좌표 표시' : '좌표 숨김',
  item.view==='three' && item.pitch+'° / '+item.yaw+'°',
  item.recent && '마지막 수 '+item.recent, item.target && '이동 가능 칸 '+item.target,
].filter(Boolean).join(' · ')
function Picker({ settings, close, apply }) {
  const [look,setLook] = useState(settings.current)
  const [favorites,setFavorites] = useState(settings.favorites)
  const [section,show] = useState('surface')
  const [marked,mark] = useState(true)
  const flat = look.view==='flat'
  const choice = flat ? 'pieces' : 'sculpture'
  const saved = favorites.some(item => sameLook(item,look))
  function change(patch) {
    setLook({ ...look, ...patch })
    if ('target' in patch || 'recent' in patch) mark(true)
  }
  function toggleFavorite() {
    setFavorites(saved ? favorites.filter(item => !sameLook(item,look)) : [look,...favorites])
  }
  return <Modal title="체스판 꾸미기" className="appearance" close={close}>
    <div className="view-select" role="group" aria-label="체스판 보기">
      {Object.entries(views).map(([view,name]) => {
        const Glyph = {flat:Grid2X2,relief:Layers,three:Box}[view]
        return <button key={view} type="button" aria-pressed={look.view===view}
          onClick={()=>{ change({view}); show('pieces') }}><Glyph size={16} />{name}</button>
      })}
    </div>
    {!!favorites.length && <div className="appearance-favorites" role="group" aria-label="즐겨찾는 조합">
      {favorites.map((item,i) => <button key={i} aria-pressed={sameLook(look,item)} onClick={() => setLook({ ...item, moveSound:look.moveSound })}
        title={favoriteLabel(item)} aria-label={favoriteLabel(item)}>
        <Swatch surface={item.surface} />{labelOf(item)} <small>{views[item.view]} · {item.size}%</small>
        {!item.coordinates && <s>a1</s>}
        {item.recent && <i className="favorite-recent" style={{background:item.recent}} />}
        {item.target && <i className="favorite-target" style={{background:item.target}} />}
      </button>)}
    </div>}
    <div className="appearance-grid" data-show={section}>
      <section className="appearance-demo">
        <Preview look={look} marked={marked} />
        <div className="appearance-row">
          <button className="appearance-star" aria-pressed={saved} onClick={toggleFavorite}
            title={saved?'즐겨찾기에서 빼기':'즐겨찾기에 추가'} aria-label="현재 조합 즐겨찾기">
            <Star size={19} fill={saved?'currentColor':'none'} /><span aria-live="polite">{labelOf(look)}</span>
          </button>
          <label><input type="checkbox" checked={marked} onChange={e => mark(e.target.checked)} />착수 표시 예시</label>
        </div>
      </section>
      <div className="appearance-tabs" role="group" aria-label="꾸미기 항목">
        {Object.entries({surface:'체스판',pieces:'기물',details:'세부 설정'}).map(([id,label]) =>
          <button key={id} aria-pressed={section===id} onClick={() => show(id)}>{label}</button>)}
      </div>
      <div className="surface-options">
        <h3>체스판</h3>
        <div className="appearance-choices" role="group" aria-label="체스판 테마">
          {Object.entries(surfaces).map(([id,s]) => <button key={id} aria-pressed={look.surface===id}
            onClick={() => change({surface:id})}>
            <Swatch surface={id} />{s.name}{look.surface===id && <Check size={16} aria-hidden="true" />}
          </button>)}
        </div>
        {look.surface==='auto' && <small>사전은 흑백, 책과 문제은행은 세이지로 표시해요.</small>}
      </div>
      <div className="piece-options">
        <h3>기물</h3>
        <div className="appearance-choices" role="group" aria-label="기물 테마">
          {Object.entries(flat ? styles : sculptures).map(([id,name]) => <button key={id} aria-pressed={look[choice]===id}
            className={id==='original' || id==='staunton' ? 'wide-sample' : ''}
            onClick={() => change({[choice]:id})}>
            <span className="piece-sample">
              {Array.from(id==='original'||id==='staunton'?'rNqK':'Nq',symbol =>
                <Piece key={symbol} color={symbol===symbol.toUpperCase()?'w':'b'} type={symbol.toLowerCase()} set={id} />)}
            </span>
            {name}{look[choice]===id && <Check size={16} aria-hidden="true" />}
          </button>)}
        </div>
        <small className="appearance-tip"> {flat ? '별표를 눌러 즐겨찾기에 저장할 수 있어요.'
          : look.view==='three' ? '적용 후 두 손가락이나 휠로 확대하고, 판 돌리기로 각도를 바꿔요.' : '평면 체스판에 입체 기물을 올려요.'}</small>
      </div>
      <Details look={look} change={change} />
    </div>
    <div className="appearance-actions">
      <button className="study-tool" onClick={() => { setLook(defaults); mark(true) }}>
        <RotateCcw size={15} />기본값
      </button>
      <span>이 기기의 학습 체스판에 적용돼요.</span>
      <button className="quiet-btn" onClick={close}>취소</button>
      <button className="forest-btn" onClick={() => apply({ current:look,favorites })}><Check size={16} />적용</button>
    </div>
  </Modal>
}

export function BoardThemes({ children }) {
  const [settings,setSettings] = useState(readLooks)
  const [open,show] = useState(false)
  const [warning,warn] = useState(false)
  const { current } = settings
  useEffect(() => {
    const wood = current.surface === 'wood'
    document.documentElement.dataset.theme = wood ? 'wood' : 'mono'
    document.querySelector('meta[name="theme-color"]').content = wood ? '#faf6ed' : '#ffffff'
  }, [current.surface])
  function persist(next) {
    setSettings(next)
    warn(!writeLooks(next))
  }
  function apply(next) {
    persist(next)
    show(false)
  }
  function saveCamera(camera) {
    persist({ ...settings, current:{ ...current, ...camera } })
  }
  return <BoardLook.Provider value={current}>
    <SaveCamera.Provider value={saveCamera}>
    <OpenThemes.Provider value={() => show(true)}>{children}</OpenThemes.Provider>
    {open && <Picker settings={settings} close={() => show(false)} apply={apply} />}
    </SaveCamera.Provider>
    {warning && <Modal title="테마 저장" close={() => warn(false)}>
      <p>기기에 설정을 저장할 수 없어 지금 열려 있는 화면에만 적용했어요.</p>
    </Modal>}
  </BoardLook.Provider>
}
