import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export function mesh(parent, geometry, material, x = 0, y = 0, z = 0) {
  const obj = new T.Mesh(geometry, material)
  obj.position.set(x, y, z)
  parent.add(obj)
  return obj
}

export function painted(width, height, draw) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  draw(canvas.getContext('2d'), width, height)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  return map
}

export function randomStream(seed) {
  return () => {
    seed = Math.imul(1664525, seed) + 1013904223 | 0
    return (seed >>> 0) / 4294967296
  }
}

function lathe(points) {
  return new T.LatheGeometry(points.map(([r, y]) => new T.Vector2(r, y)), 40)
}

function ball(x, y, z, r) {
  return new T.SphereGeometry(r, 24, 16).translate(x, y, z)
}

function ring(y, r, tube = .012) {
  return new T.TorusGeometry(r, tube, 8, 40).rotateX(Math.PI / 2).translate(0, y, 0)
}

function join(parts) {
  return mergeGeometries(parts.map(g => g.index ? g.toNonIndexed() : g))
}

// Profiles are measured in board squares. Keep the two finishes separate to share all six moulds.
export function carve(type) {
  const body = [lathe([[0, 0], [.31, 0], [.33, .022], [.33, .067], [.315, .084],
    [.306, .095], [.31, .11], [.297, .14], [.255, .17], [.238, .18], [.24, .205], [0, .205]])]
  const trim = [ring(.077, .318), ring(.172, .25, .009)]
  const height = { p: .57, r: .68, n: .37, b: .84, q: .98, k: 1.03 }[type]
  const r = type === 'r'
  body.push(lathe([[.235, .192], [.232, .225], [r ? .219 : .178, .28], [r ? .2 : .133, height * .65],
    [r ? .206 : .116, height * .84], [r ? .225 : .155, height - .04], [.211, height - .02],
    [.22, height], [.216, height + .022], [.175, height + .048], [0, height + .048]]))
  trim.push(ring(height - .028, .202))
  if (type === 'p') body.push(ball(0, .765, 0, .187))
  if (type === 'r') {
    body.push(lathe([[0, .68], [.22, .68], [.268, .744], [.268, .83], [0, .83]]))
    trim.push(ring(.756, .268))
    for (let i = 0; i < 8; i++) {
      body.push(new T.BoxGeometry(.112, .123, .09).translate(0, .88, .22).rotateY(i * Math.PI / 4))
    }
  }
  if (type === 'n') {
    // A curved muzzle, arched neck and cut mane in profile, facing the opposite army.
    const horse = new T.Shape()
    horse.moveTo(-.19, .39)
    horse.bezierCurveTo(-.16, .58, .103, .68, .045, .844)
    horse.lineTo(-.06, .795)
    horse.lineTo(-.25, .72)
    horse.quadraticCurveTo(-.345, .74, -.32, .87)
    horse.lineTo(-.127, 1.114)
    horse.lineTo(-.116, 1.266)
    horse.lineTo(-.016, 1.167)
    horse.bezierCurveTo(.195, 1.14, .328, .878, .275, .593)
    horse.lineTo(.223, .644)
    horse.lineTo(.186, .39)
    horse.closePath()
    body.push(new T.ExtrudeGeometry(horse, { depth: .167, bevelSegments: 4, bevelSize: .033,
      bevelThickness: .045, curveSegments: 15 }).translate(0, 0, -.0835))
    for (const sign of [-1, 1]) {
      trim.push(ball(-.1, 1.021, sign * .132, .03), ball(-.268, .845, sign * .129, .015))
      const mane = [[.019, 1.166], [.172, 1.048], [.25, .882], [.245, .694]]
      trim.push(new T.TubeGeometry(new T.CatmullRomCurve3(mane.map(([x, y]) => new T.Vector3(x, y, sign * .122))),
        18, .014, 7, false))
    }
  }
  if (type === 'b') {
    body.push(lathe([[0, .87], [.143, .87], [.182, .96], [.19, 1.016], [.17, 1.094],
      [.115, 1.184], [.04, 1.27], [0, 1.29]]))
    trim.push(ball(0, 1.303, 0, .052), ring(.905, .158))
    // Inlaid diagonal mitre stripe.
    trim.push(new T.TorusGeometry(.176, .014, 7, 36).scale(1.04, 1.03, 1)
      .rotateX(Math.PI / 2).rotateZ(.79).translate(0, 1.067, 0))
  }
  if (type === 'q' || type === 'k') {
    const king = type === 'k'
    body.push(lathe([[0, 1], [.144, 1], [.16, 1.1], [.205, 1.216], [.224, 1.241],
      [.225, 1.27], [.153, 1.288], [.128, 1.32], [0, 1.339]]))
    trim.push(ring(1.234, .226, .016), ring(1.092, .167))
    if (king) {
      trim.push(new T.BoxGeometry(.071, .3, .071).translate(0, 1.466, 0),
        new T.BoxGeometry(.227, .068, .069).translate(0, 1.51, 0))
      body.push(ball(0, 1.317, 0, .087))
    } else {
      body.push(ball(0, 1.3, 0, .129))
      for (let i = 0; i < 9; i++) {
        const angle = i * 2 * Math.PI / 9
        trim.push(ball(.22 * Math.sin(angle), 1.353, .22 * Math.cos(angle), .034),
          new T.CylinderGeometry(.022, .064, .112, 8).translate(0, 1.294, .212).rotateY(angle))
      }
      trim.push(ball(0, 1.463, 0, .052))
    }
  }
  const scale = type === 'p' ? .84 : type === 'n' ? .93 : 1
  return [join(body), join(trim)].map(g => g.scale(scale, scale, scale))
}

export function pieces() {
  const shapes = new Map()
  const finishes = {
    w: new T.MeshPhongMaterial({ color: 0xfff2cf, specular: 0xfff1d9, shininess: 48 }),
    b: new T.MeshPhongMaterial({ color: 0x202843, specular: 0x9cbfec, shininess: 32 }),
    gold: new T.MeshPhongMaterial({ color: 0xe8ab55, specular: 0xfff2c4, shininess: 27 }),
  }
  const shadow = new T.MeshBasicMaterial({ transparent: true, depthWrite: false, map: painted(64, 64, g => {
    const gradient = g.createRadialGradient(32, 32, 0, 32, 32, 32)
    gradient.addColorStop(0, '#000a19ee')
    gradient.addColorStop(.54, '#000618a0')
    gradient.addColorStop(1, '#00050b00')
    g.fillStyle = gradient
    g.fillRect(0, 0, 64, 64)
  }) })
  const floor = new T.PlaneGeometry(1.12, 1.12).rotateX(-Math.PI / 2)
  return {
    make({ type, color, square }) {
      if (!shapes.has(type)) shapes.set(type, carve(type))
      const group = new T.Group()
      group.userData = { square, type, color }
      shapes.get(type).forEach((geometry, index) => {
        const m = mesh(group, geometry, index ? finishes.gold : finishes[color])
        m.castShadow = true
        m.receiveShadow = true
      })
      if (type === 'n') group.rotation.y = color === 'w' ? -1.05 : Math.PI - 1.05
      mesh(group, floor, shadow, 0, .009)
      return group
    },
    dispose() {
      shapes.forEach(pair => pair.forEach(g => g.dispose()))
      Object.values(finishes).forEach(m => m.dispose())
      shadow.map.dispose()
      shadow.dispose()
      floor.dispose()
    },
  }
}

function stone(wood) {
  return painted(1536, 1536, (g, w, h) => {
    const random = randomStream(847)
    const unit = w / 8
    for (let i = 0; i < 64; i++) {
      const x = i % 8, y = Math.floor(i / 8)
      const dark = (x + y) % 2
      g.save()
      g.translate(x * unit, y * unit)
      g.fillStyle = dark ? wood ? '#70371f' : '#344963' : wood ? '#e5aa6b' : '#c1cbd0'
      g.fillRect(0, 0, unit, unit)
      g.strokeStyle = '#14203588'
      g.lineWidth = 1.8
      g.strokeRect(0, 0, unit, unit)
      g.strokeStyle = '#fff0bd55'
      g.lineWidth = .8
      g.strokeRect(2, 2, unit - 4, unit - 4)
      g.fillStyle = dark ? '#f0d7a480' : '#25364d72'
      g.font = '600 16px Georgia'
      g.fillText('abcdefgh'[x] + (8 - y), 9, 22)
      g.restore()
    }
    // Fine mineral grain, with occasional veins running across consecutive squares.
    const image = g.getImageData(0, 0, w, h)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const phase = (wood ? x * .43 : (x + y) / 29) + Math.sin(y / 49) + Math.sin((x - y) / 19) * .4
        const vein = Math.sin(phase + .22 * Math.sin(y / 6) + .13 * Math.cos(x / 3))
        const value = (random() - .5) * 10 + (wood ? 7 : 4) * vein + (vein > .985 ? 7 : 0)
        const j = (y * w + x) * 4
        for (let k = 0; k < 3; k++) image.data[j + k] += value
      }
    }
    g.putImageData(image, 0, 0)
  })
}

export function board(scene) {
  const maps = new Map()
  const material = new T.MeshPhongMaterial({ specular: 0x58627b, shininess: 68 })
  const top = mesh(scene, new T.PlaneGeometry(8, 8).rotateX(-Math.PI / 2), material)
  top.receiveShadow = true
  const bronze = new T.MeshPhongMaterial({ color: 0xd99d4d, specular: 0xffdec0 })
  const base = new T.MeshPhongMaterial({ color: 0x172037, specular: 0x998866 })
  mesh(scene, new T.BoxGeometry(8.48, .29, 8.48), base, 0, -.149)
  mesh(scene, new T.BoxGeometry(8.49, .048, 8.49), bronze, 0, -.212)
  for (let i = 0; i < 4; i++) {
    const side = new T.Group()
    side.rotation.y = Math.PI / 2 * i
    scene.add(side)
    for (const z of [4.023, 4.204]) mesh(side, new T.BoxGeometry(z * 2, .014, .021), bronze, 0, 0, z)
    for (let j = 0; j < 8; j++) {
      mesh(side, new T.BoxGeometry(.073, .011, .073), bronze, j - 3.5, 0, 4.115).rotation.y = .785
    }
  }
  return {
    finish(wood) {
      if (!maps.has(wood)) maps.set(wood, stone(wood))
      material.map = maps.get(wood)
      material.map.anisotropy = 4
    },
    dispose() { maps.forEach(map => map.dispose()) },
  }
}

export function release(root) {
  const geometries = new Set(), materials = new Set()
  root.traverse(obj => {
    if (obj.geometry) geometries.add(obj.geometry)
    if (obj.material) materials.add(obj.material)
  })
  geometries.forEach(g => g.dispose())
  materials.forEach(m => { m.map?.dispose(); m.dispose() })
  root.clear()
}
