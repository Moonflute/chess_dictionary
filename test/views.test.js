import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Box3, OrthographicCamera, Vector3 } from 'three'
import { pieceSet } from '../src/themes/sculptures.js'
import { boardSquares } from '../src/boardMoves.js'
import { cleanLook, defaults, readLooks, sameLook, sculptures, writeLooks } from '../src/themes/looks.js'
import { normalZoom, projection, projectSquare, rotateCamera, zoomAt } from '../src/themes/projection.js'
import { impact } from '../src/themes/moveSound.js'

test('legacy looks keep their palette, favorites and flat pieces', () => {
  const legacy = { pieces:'classic', surface:'sage', size:88, coordinates:false }
  const settings = readLooks({ getItem:() => JSON.stringify({ current:legacy, favorites:[legacy] }) })
  assert.deepEqual(settings.current, { ...defaults, ...legacy })
  assert.deepEqual(settings.favorites, [settings.current])
  assert.deepEqual(cleanLook({ view:'invalid', yaw:Infinity, pitch:0, sculpture:'__proto__' }), defaults)
  const relief = cleanLook({ ...legacy, view:'relief', sculpture:'knights' })
  const live = cleanLook({ ...relief, view:'three', yaw:-45, pitch:76 })
  assert.equal(sameLook(relief, live), false)
  assert.equal(sameLook(live, { ...live,pitch:44 }), false)
  assert.equal(sameLook(live, { ...live,pieces:'pixel' }), true)
  assert.equal(sameLook(relief, { ...relief,yaw:112 }), true)
  assert.equal(sameLook(relief, { ...relief,sculpture:'marble' }), false)
})

test('each 3D design has a matching 6 by 2 transparent portrait sheet for offline use', () => {
  assert.equal(Object.keys(sculptures).length, 7)
  for (const sculpture of Object.keys(sculptures)) {
    assert.equal(cleanLook({ sculpture }).sculpture, sculpture)
    const data = readFileSync(new URL('../src/themes/portraits/' + sculpture + '.webp',import.meta.url))
    assert.equal(data.toString('ascii',8,16),'WEBPVP8X')
    assert.ok(data[20] & 0x10)
    assert.equal(data.readUIntLE(24,3) + 1,6 * 192)
    assert.equal(data.readUIntLE(27,3) + 1,2 * 192)
  }
})

test('all 84 models have finite bounds and share geometry across repeated pieces', () => {
  // Only the two procedural finishes need a canvas in this geometry test.
  let paints = 0
  const context = {
    createImageData:(w,h) => ({ data:new Uint8ClampedArray(w*h*4) }),
    putImageData:() => { paints++ },
  }
  const document = globalThis.document
  globalThis.document = { createElement:() => ({ getContext:() => context }) }
  try {
    for (const design of Object.keys(sculptures)) {
      const models = pieceSet(design)
      for (const color of 'wb') for (const type of 'kqrbnp') {
        const model = models.make(type,color)
        assert.equal(model.name,color+type)
        const box = new Box3().setFromObject(model)
        assert.ok(!box.isEmpty() && box.max.y > .35 && box.max.y < 1.6,design+' '+model.name)
        const other = models.make(type,color)
        assert.notEqual(model,other)
        assert.equal(model.children[0].geometry,other.children[0].geometry)
      }
      models.dispose()
    }
    assert.equal(paints,4)
  } finally {
    if (document) globalThis.document = document
    else delete globalThis.document
  }
})

test('every projected square maps back to its name for both orientations at different angles and sizes', () => {
  for (const orientation of ['black','white']) for (const pitch of [30,54,76]) {
    for (const yaw of [-180,-92,-45,0,10,57,90,175]) for (const controls of [true,false]) {
      const squares = boardSquares(orientation)
      const view = projection({ pitch,yaw },controls)
      const { width:w,offset,eye } = view
      // A CSS 2D matrix requires all six values, including both translation terms.
      const css = /^translate\(([^%]+)%,([^%]+)%\) matrix\(([^)]+)\)$/.exec(view.transform)
      assert.deepEqual(css[3].split(',').map(Number), [...view.matrix,0,0].map(n => n || 0))
      assert.equal(Number(css[1]),0)
      assert.equal(Number(css[2]),offset * 100)
      const camera = new OrthographicCamera(-w / 2,w / 2,w * (.5 + offset),w * (offset - .5),.1,48)
      camera.position.fromArray(eye).multiplyScalar(20)
      camera.lookAt(0,0,0)
      camera.updateMatrixWorld()
      const rect = { left:27.4,top:88.5,width:controls ? 257 : 601,height:controls ? 257 : 601 }
      for (let i = 0;i < 64;i++) {
        const v = new Vector3(i % 8 - 3.5,0,Math.floor(i / 8) - 3.5).project(camera)
        const x = rect.left + (v.x + 1) * rect.width / 2
        const y = rect.top + (1 - v.y) * rect.height / 2
        assert.equal(projectSquare(squares,rect,x,y,view),squares[i])
        assert.ok(Math.abs(v.x) < 1 && Math.abs(v.y) < 1)
      }
      assert.equal(projectSquare(squares,rect,rect.left,rect.top,view),null)
    }
  }
})

test('orbit tilt is bounded and azimuth wraps in either direction', () => {
  assert.deepEqual(rotateCamera({ pitch:57,yaw:0 },300,300,300), { yaw:75,pitch:76 })
  assert.deepEqual(rotateCamera({ pitch:57,yaw:0 },-300,-300,300), { yaw:-75,pitch:30 })
})

test('wheel and pinch track their focus and rescale the camera and the grid together', () => {
  const squares = boardSquares('black')
  const rect = { left:20,top:32,width:320,height:320 }
  const from = { x:.07,y:.1 }, to = { x:-.05,y:.18 }
  const frame = zoomAt(normalZoom,2,from,to)
  const still = zoomAt(normalZoom,2,from)
  const sample = (zoom,at) => {
    const view = projection({ pitch:58,yaw:22 },true,zoom)
    const { width:w,shift,offset,eye } = view
    const camera = new OrthographicCamera(w*(-.5-shift),w*(.5-shift),w*(.5+offset),w*(offset-.5),.1,48)
    camera.position.fromArray(eye).multiplyScalar(20)
    camera.lookAt(0,0,0)
    camera.updateMatrixWorld()
    for (let i=0; i<64; i++) {
      const v = new Vector3(i%8-3.5,0,Math.floor(i/8)-3.5).project(camera)
      const x = rect.left + (1+v.x)*160
      const y = rect.top + (1-v.y)*160
      const visible = Math.abs(v.x)<1 && Math.abs(v.y)<1
      assert.equal(projectSquare(squares,rect,x,y,view), visible ? squares[i] : null)
    }
    return projectSquare(squares,rect,rect.left+(at.x+.5)*320,rect.top+(at.y+.5)*320,view)
  }
  const anchor = sample(normalZoom,from)
  assert.ok(anchor)
  assert.equal(sample(frame,to),anchor)
  assert.equal(sample(still,from),anchor)
  assert.deepEqual(zoomAt(frame,.5,to,from),normalZoom)
  assert.deepEqual(zoomAt(normalZoom,.001,from),{ scale:.6,x:0,y:0 })
  assert.deepEqual(zoomAt(normalZoom,20,{ x:-.5,y:.5 }),{ scale:3,x:1,y:-1 })
})

test('the short move sound has a distinct transient and a quiet tail without clipping', () => {
  for (const rate of [44100,48000]) {
    const samples = impact(rate)
    const peak = chunk => Math.max(...chunk.map(Math.abs))
    assert.equal(samples.length,Math.ceil(rate*.095))
    assert.equal(samples[0],0)
    assert.ok(peak(samples.slice(0,160))>.25)
    assert.ok(peak(samples)<1)
    assert.ok(peak(samples.slice(-100))<.001)
  }
})

test('sound is enabled for old settings and a mute survives a camera change and reload', () => {
  const device = new Map()
  const store = { setItem:(k,v) => device.set(k,v), getItem:k => device.get(k) }
  const legacy = cleanLook({ view:'three', sculpture:'prism' })
  assert.equal(legacy.moveSound,true)
  const muted = { ...legacy, moveSound:false }
  assert.equal(sameLook(legacy,muted),true)
  writeLooks({ current:muted, favorites:[legacy] }, store)
  const settings = readLooks(store)
  writeLooks({ ...settings,current:{ ...settings.current,pitch:61 } },store)
  assert.equal(readLooks(store).current.moveSound,false)
})
