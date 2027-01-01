// "auto" preserves the original grey dictionary and sage study boards.
export const surfaces = {
  auto: { name:'화면별', light:'#f3ebd4', dark:'#769685' },
  mono: { name:'흑백', light:'#ededed', dark:'#919191', ink:'#222222', recent:'#777777' },
  wood: { name:'원목', light:'#f2d6ac', dark:'#b77d50', ink:'#522b12', recent:'#eaa121' },
  sage: { name:'세이지', light:'#f3ebd4', dark:'#769685', ink:'#1e493b', recent:'#eaca58' },
  olive: { name:'올리브', light:'#eff0d4', dark:'#7d9a55', ink:'#244524' },
  blue: { name:'블루', light:'#e1edf3', dark:'#6e93b5', ink:'#173d5d' },
  walnut: { name:'월넛', light:'#ecd2a7', dark:'#905d42', ink:'#4c291e' },
  paper: { name:'종이', light:'#fffef7', dark:'#e5ded0', ink:'#372f26', recent:'#f1c455' },
  jade: { name:'청옥', light:'#d5ede5', dark:'#4b897f', ink:'#113f3b' },
  night: { name:'야간', light:'#91a2bd', dark:'#40516e', ink:'#192741', target:'#effaff' },
  lilac: { name:'라일락', light:'#f2eaf7', dark:'#9c87b6', ink:'#432858' },
  clay: { name:'클레이', light:'#f9e1cd', dark:'#bf7862', ink:'#5c3027' },
}

export const styles = {
  original:'기본', classic:'클래식', bold:'볼드', print:'활자', carved:'조각목', modern:'모던', pixel:'픽셀',
}
export const views = { flat:'2D', relief:'2.5D', three:'전체 3D' }
export const sculptures = {
  club:'클럽', prism:'프리즘', toy:'토이', marble:'대리석', crystal:'크리스탈', knights:'중세 기사단', staunton:'원목 스타운턴',
}
export const homeCamera = { pitch:54, yaw:10 }
export const defaults = {
  surface:'auto', view:'flat', pieces:'original', sculpture:'club', ...homeCamera,
  size:96, coordinates:true, moveSound:true, recent:'', target:'',
}
const key = 'chess-board-appearance-v1'
const color = value => typeof value === 'string' && /^#[a-f0-9]{6}$/i.test(value) ? value.toLowerCase() : ''
const contains = (map, name) => typeof name === 'string' && Object.hasOwn(map, name)

export function cleanLook(value) {
  return {
    surface: contains(surfaces,value?.surface) ? value.surface : defaults.surface,
    pieces: contains(styles,value?.pieces) ? value.pieces : defaults.pieces,
    view: contains(views,value?.view) ? value.view : defaults.view,
    sculpture: contains(sculptures,value?.sculpture) ? value.sculpture : defaults.sculpture,
    pitch: Number.isInteger(value?.pitch) && value.pitch>=30 && value.pitch<=76 ? value.pitch : defaults.pitch,
    yaw: Number.isInteger(value?.yaw) && Math.abs(value.yaw)<=180 ? value.yaw : defaults.yaw,
    size: Number.isInteger(value?.size) && value.size >= 75 && value.size <= 105 ? value.size : defaults.size,
    coordinates: value?.coordinates !== false,
    moveSound: value?.moveSound !== false,
    recent: color(value?.recent),
    target: color(value?.target),
  }
}

export function sameLook(a,b) {
  const shared = ['view','surface','size','coordinates','recent','target']
  if (!shared.every(key => a[key] === b[key])) return false
  if (a.view==='flat') return a.pieces===b.pieces
  return a.sculpture===b.sculpture && (a.view!=='three' || (a.pitch===b.pitch && a.yaw===b.yaw))
}

export function readLooks(storage) {
  const fallback = { current:defaults, favorites:[] }
  try {
    const device = storage ?? localStorage
    if (device.getItem('opening-theme') === 'wood') fallback.current = { ...defaults, surface:'wood' }
    const saved = JSON.parse(device.getItem(key))
    if (!saved?.current) return fallback
    const favorites = []
    if (Array.isArray(saved.favorites)) {
      for (const item of saved.favorites) {
        if (!contains(surfaces,item?.surface) || !contains(styles,item?.pieces)) continue
        const look = cleanLook(item)
        if (!favorites.some(old => sameLook(old,look))) favorites.push(look)
      }
    }
    return { current:cleanLook(saved.current),favorites }
  } catch { return fallback }
}

export function writeLooks(settings,storage) {
  try {
    const device = storage ?? localStorage
    device.setItem(key, JSON.stringify(settings))
    // Keep the pre-paint background and earlier releases in sync.
    device.setItem('opening-theme', settings.current.surface === 'wood' ? 'wood' : 'mono')
    return true
  } catch { return false }
}

export function colorsFor(look) {
  const s = surfaces[look.surface]
  return {
    recent:look.recent || s.recent || (look.surface === 'auto' ? '#eaca58' : '#f9db33'),
    target:look.target || s.target || s.ink || '#1e493b',
  }
}

export function boardProps(look) {
  const s = surfaces[look.surface]
  const { recent,target } = colorsFor(look)
  const custom = look.surface !== 'auto'
  return {
    'data-surface':look.surface, 'data-coordinates':look.coordinates ? 'on' : 'off',
    style: {
      '--piece-size':look.size+'%',
      ...(custom && {
        '--light':s.light, '--dark':s.dark, '--mark':s.ink, '--preview':s.ink,
        '--board-edge':look.surface === 'wood' ? '#754525' : s.dark,
      }),
      ...((custom || look.recent) && { '--recent':recent+'94', '--recent-edge':recent }),
      ...((custom || look.target) && { '--target':target }),
    },
  }
}
