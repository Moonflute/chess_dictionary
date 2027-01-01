import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  boardProps, cleanLook, colorsFor, defaults, readLooks, sameLook, styles, surfaces, writeLooks,
} from '../src/themes/looks.js'

function storage() {
  const values = new Map()
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key,value),
  }
}

test('the original screen colors are inherited until a surface is chosen', () => {
  const device = storage()
  assert.deepEqual(readLooks(device), { current:defaults, favorites:[] })
  device.setItem('opening-theme','mono')
  assert.deepEqual(boardProps(readLooks(device).current).style, { '--piece-size':'96%' })
  device.setItem('opening-theme','wood')
  const look = readLooks(device).current
  assert.equal(look.surface, 'wood')
  assert.equal(look.pieces, 'original')
  assert.equal(boardProps(look).style['--light'], surfaces.wood.light)
})

test('every piece set works independently of the board palette', () => {
  for (const [surface,theme] of Object.entries(surfaces)) {
    const props = boardProps({ ...defaults, surface })
    if (surface !== 'auto') {
      assert.equal(props.style['--light'], theme.light)
      assert.equal(props.style['--dark'], theme.dark)
      assert.notEqual(theme.light, theme.dark)
      for (const key of ['--mark','--target','--recent-edge']) assert.match(props.style[key], /^#[0-9a-f]{6}$/)
    }
    for (const pieces of Object.keys(styles)) {
      const look = { ...defaults, surface, pieces }
      assert.deepEqual(cleanLook(look), look)
      assert.deepEqual(boardProps(look), props)
    }
  }
})

test('overrides can be applied or cleared independently, even on the automatic surface', () => {
  const adjusted = { ...defaults, coordinates:false, size:105, recent:'#ff0011', target:'#123abc' }
  const props = boardProps(adjusted)
  assert.equal(props['data-coordinates'], 'off')
  assert.equal(props.style['--piece-size'], '105%')
  assert.equal(props.style['--recent'], '#ff001194')
  assert.equal(props.style['--target'], '#123abc')
  assert.equal(boardProps({ ...adjusted,target:'' }).style['--target'], undefined)
  assert.equal(colorsFor({ ...adjusted,surface:'night',target:'' }).target, surfaces.night.target)
  assert.equal(boardProps({ ...adjusted,recent:'' }).style['--recent'], undefined)
})

test('favorites keep size, coordinates and colors, and distinguish similar combinations', () => {
  const device = storage()
  const a = { ...defaults, surface:'jade', pieces:'carved', size:75, coordinates:false }
  const b = { ...a, recent:'#aabbee', target:'#ffeecc' }
  assert.equal(sameLook(a,b),false)
  const settings = { current:b, favorites:[a,b] }
  assert.equal(writeLooks(settings,device),true)
  assert.deepEqual(readLooks(device),settings)
  writeLooks({ current:defaults, favorites:[a,b,b,null,{ ...a,pieces:'missing' }] },device)
  assert.deepEqual(readLooks(device),{ current:defaults, favorites:[a,b] })
  assert.deepEqual(readLooks(storage()).favorites,[])
})

test('invalid or unavailable local preferences fall back safely', () => {
  assert.deepEqual(cleanLook({ surface:'constructor', pieces:'__proto__', size:'98',
    coordinates:0, recent:'url(x)', target:'#fff' }),defaults)
  for (const size of [74,80.5,106]) assert.equal(cleanLook({ size }).size,defaults.size)
  assert.equal(cleanLook({ target:'#AAbbEE' }).target,'#aabbee')
  const corrupted = { getItem: key => key === 'opening-theme' ? 'wood' : '{' }
  assert.equal(readLooks(corrupted).current.surface,'wood')
  const blocked = { getItem() { throw Error() }, setItem() { throw Error() } }
  const fallback = readLooks(blocked)
  assert.deepEqual(fallback,{ current:defaults, favorites:[] })
  assert.equal(writeLooks(fallback,blocked),false)
})
