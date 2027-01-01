import { memo, useContext, useId } from 'react'
import { defaultPieces } from 'react-chessboard'
import { BoardLook } from './context'

const portraits = import.meta.glob('./portraits/*.webp', { eager:true, import:'default' })

// Original silhouettes, drawn on the same 48-unit square as the theme samples.
const modern = {
  k:'M21 4H27V9H32V14H27V18H38L34 36H14L10 18H21V14H16V9H21Z',
  q:'M7 12L17 21L24 6L31 21L41 12L35 36H13Z',
  r:'M10 10H16V16H21V10H27V16H32V10H38V22L33 26V36H15V26L10 22Z',
  n:'M19 7L34 14L38 36H12L26 23V19L15 27L8 22L19 10Z',
  b:'M24 6L30 13L22 24L33 16L37 23L30 36H18L11 23Z',
  p:'M24 15L14 37H34Z',
}
const bold = {
  k:'M22 3H26V8H31V11H26V18C38 11 45 19 39 28L34 35H14L9 28C3 19 10 11 22 18V11H17V8H22Z',
  q:'M7 14L15 22L16 10L21 20L24 7L28 20L33 10L34 22L41 14L35 35H13Z',
  r:'M8 10H15V16H20V10H28V16H33V10H40V22L35 25V35H13V25L8 22Z',
  n:'M8 25L11 30L18 28L25 23Q25 28 14 35H39C41 22 39 11 26 9L22 5L21 10L15 7L16 14Z',
  b:'M24 8Q6 22 16 29L12 35H36L32 29Q42 22 24 8Z',
  p:'M18 26A9 9 0 1 1 30 26L34 35H14Z',
}
const pixels = {
  k:'000001100000/000111111000/000001100000/000001100000/011111111110/011111111110/001111111100/000111111000/000111111000/001111111100/011111111110',
  q:'000001100000/110001100011/110001100011/111011110111/011111111110/011111111110/001111111100/000111111000/001111111100/011111111110',
  r:'011001100110/011001100110/011111111110/011111111110/001111111100/000111111000/000111111000/001111111100/011111111110',
  b:'000001100000/000011110000/000111011000/001110111100/001101111100/000111111000/000011110000/000111111000/001111111100/011111111110',
  n:'000110011000/000111111100/001111111100/011011111110/111111111110/111100111110/000001111110/000111111100/001111111100/011111111110',
  p:'000011110000/000111111000/000111111000/000011110000/000011110000/000111111000/001111111100/001111111100',
}
const pixelPaths = Object.fromEntries(Object.entries(pixels).map(([type,sprite]) => {
  const rows = sprite.split('/')
  let d = ''
  rows.forEach((row,j) => [...row].forEach((bit,i) => {
    if (bit === '1') d += 'M'+(6+i*3)+' '+(40-(rows.length-j)*3)+'h3v3h-3z'
  }))
  return [type,d]
}))
const pixelCuts = { k:'M15 25H33', n:'M15 20H18', b:'M29 16H26V20H23V23', q:'M14 28H34', r:'M13 23H35', p:'M19 28H29' }

function Geometry({ set, type, white, detail }) {
  const ink = (d,w=1.8) => <path d={d} fill="none" stroke={detail} strokeWidth={w} />
  const eye = (x,y,r) => <circle cx={x} cy={y} r={r} fill={detail} stroke="none" />
  const tips = (points,r) => points.map(([x,y]) => <circle key={x} cx={x} cy={y} r={r} />)
  if (set==='pixel') return <g strokeLinejoin="miter" strokeLinecap="butt">
    <path d={pixelPaths[type]} strokeWidth="2.5" />
    <path d={pixelPaths[type]} stroke="none" />
    {ink('M14 34H34',1.6)}{ink(pixelCuts[type],type==='n'||type==='b'?3:2)}
  </g>
  if (set==='modern') return <g strokeLinejoin="miter">
    <path d={modern[type]} />
    {type==='p' && <circle cx="24" cy="17" r="7" />}
    <path d="M10 39H38V42H10Z" />
    {type==='n' && eye(20,15,1.65)}
    {type==='r' && ink('M13 22H35',2)}
    {(type==='k'||type==='q') && ink('M16 30H32',2)}
  </g>
  if (set==='bold') return <>
    <path d={bold[type]} />
    {type==='q' && tips([[7,14],[16,10],[24,7],[33,10],[41,14]],1.6)}
    {type==='k' && ink('M24 20V28',2.4)}
    {type==='b' && <><circle cx="24" cy="8" r="3" />{ink('M31 15L23 24',3)}</>}
    {type==='r' && ink('M12 22H36',2.4)}
    {type==='n' && <>{eye(19,17,1.9)}{ink('M27 15Q34 20 33 29',2.4)}</>}
    {type==='p' && ink('M19 27H29',1.9)}
    <path d={type==='p'?'M15 34H33Q38 35 38 41H10Q10 35 15 34Z':'M13 33H35Q40 34 40 41H8Q8 34 13 33Z'} />
    {!white && ink('M14 33H34',2.4)}
  </>

  const print = set==='print'
  const fine = print || set==='carved'
  return <g transform={print?'translate(3 -.2) scale(.875 1)':undefined}>
    {['k','q','b'].includes(type) && <path d={fine?'M17 23C19 28 17 32 13 35L13 36H35L35 35C31 32 29 28 31 23Z':'M16 23Q19 29 13 36H35Q29 29 32 23Z'} />}
    {type==='k' && <>
      <path d="M24 4V13M19 8H29" strokeWidth={print?2.65:3.7} />
      <path d="M24 11Q29 15 27 18C34 11 42 15 39 22L34 28Q24 25 14 28L9 22C6 15 14 11 21 18Q19 15 24 11Z" />
      {ink('M14 28Q24 25 34 28M20 17L24 24L28 17')}
    </>}
    {type==='q' && <>
      <path d="M7 13L15 20L15 9L21 19L24 6L27 19L33 9L33 20L41 13L34 27Q24 24 14 27Z" />
      {tips([[7,13],[15,9],[24,6],[33,9],[41,13]],print?1.65:2.05)}
      {ink('M14 27Q24 24 34 27M14 23Q24 21 34 23',1.45)}
    </>}
    {type==='r' && <>
      <path d="M10 9H16V15H21V9H27V15H32V9H38V20L33 24V33L36 36H12L15 33V24L10 20Z" />
      {ink('M11 20H37M15 24H33M15 33H33',1.45)}
    </>}
    {type==='b' && <>
      <path d="M24 9C11 18 11 23 17 27Q24 25 31 27C37 23 37 18 24 9Z" />
      <circle cx="24" cy="7.6" r="2.8" />
      {ink('M30 15L23 22',2.45)}{ink('M17 27Q24 25 31 27',1.6)}
      {fine && ink('M13 32Q24 29 35 32',1.5)}
    </>}
    {type==='n' && <>
      <path d="M14 36C15 30 26 27 26 20Q21 22 18 26L11 29L7 24L14 14L18 11L17 5L23 10L26 6L28 10C40 14 39 28 37 36Z" />
      {ink('M12 26L15 24M26 20L27 17M26 12Q34 17 33 31',1.65)}{eye(18,16,1.55)}
      {fine && ink('M29 12Q38 19 36 30',1)}
    </>}
    {type==='p' && (print ? <>
      <path d="M20 21Q24 30 13 35H35Q24 30 28 21Z" /><circle cx="24" cy="17" r="6.7" /><path d="M18 24H30V26H18Z" />
    </> : <>
      <path d="M18 25C19 28 17 33 14 36H34C31 33 29 28 30 25Z" /><circle cx="24" cy="18" r="7.7" />
      <path d="M16 22H32C36 22 36 26 32 26H16C12 26 12 22 16 22Z" />
      {!white && ink('M16 26H32',1.35)}
    </>)}
    <path d={print?'M13 35H35L39 39H42V42H6V39H9Z':'M12 36Q8 37 8 42H40Q40 37 36 36Z'} />
    {ink('M12 36H36',white?1:1.5)}
    {fine && ink('M11 39H37',1)}
    {fine && type!=='n' && ink('M28 29L29 33M30 29L31 33',1)}
    {set==='carved' && <path fill="#fff7df" opacity=".55" stroke="none" d="M13 37H28L27 38H12ZM16 35L19 29H21L19 35Z" />}
  </g>
}

const ebony = ['#25160c','#79502e','#452716','#24160f','#603820']
const ivory = ['#e2b478','#fff7d9','#fae7c5','#c0905c','#f6d693']
const weights = { print:1.55, bold:2.85, modern:2.35 }
function Glyph({ set, color, type }) {
  const id = useId()
  if (set === 'original') {
    const Shape = defaultPieces[color + type.toUpperCase()]
    return <Shape />
  }
  const white = color==='w', carved = set==='carved'
  const edge = carved ? '#3b2417' : set==='print' ? '#171410' : set==='modern' ? '#142531' : '#14181c'
  const body = carved ? 'url(#'+id+')' : white ? '#fffefd' : edge
  const detail = white ? edge : carved ? '#d8ab78' : '#fffdf6'
  return <svg viewBox="0 0 48 48" focusable="false">
    {carved && <defs><linearGradient id={id}>
      {(white?ivory:ebony).map((c,i) => <stop key={c} offset={[0,.26,.55,.87,1][i]} stopColor={c} />)}
    </linearGradient></defs>}
    <g strokeLinecap="round" strokeLinejoin="round" stroke={edge} fill={body} strokeWidth={weights[set] || 2.05}>
      <Geometry set={set} type={type} white={white} detail={detail} />
    </g>
  </svg>
}

export default memo(function Piece({ color, type, set }) {
  const look = useContext(BoardLook)
  const design = set || (look.view === 'flat' ? look.pieces : look.sculpture)
  const sheet = portraits['./portraits/'+design+'.webp']
  return <span className="piece" aria-hidden="true" data-set={design} data-color={color}>
    {sheet ? <span className="portrait" style={{
      backgroundImage:'url('+sheet+')',
      backgroundPosition:('kqrbnp'.indexOf(type)*20)+'% '+(color==='w'?'0%':'100%'),
    }} /> : <Glyph color={color} type={type} set={design} />}
  </span>
})
