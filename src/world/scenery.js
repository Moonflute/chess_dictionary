import * as T from 'three'
import { mesh, painted, randomStream, release } from './models.js'

const palettes = {
  grove: ['#020922', '#183963', '#93b7c2', '#101f33', '#ffe3a4'],
  rain: ['#070c1a', '#253350', '#807999', '#141838', '#ffb385'],
  snow: ['#0b1631', '#3e6e9d', '#e4ddea', '#59739a', '#ebfaff'],
  hearth: ['#110f28', '#563748', '#f6ac70', '#301e2d', '#ffae4e'],
  deep: ['#032339', '#0c5b7a', '#42c8d6', '#06304a', '#8cffff'],
  orbit: ['#09031e', '#301b57', '#a675b7', '#100f2c', '#d8bcff'],
  florence: ['#1a1d52', '#905579', '#ffb583', '#402849', '#ffe9bc'],
  palace: ['#231133', '#a4484b', '#ffcf6a', '#551e35', '#ffd575'],
  moor: ['#0b1e31', '#567e87', '#d8ccb4', '#183435', '#ffe8ae'],
}

function glow(g, x, y, radius, color) {
  const halo = g.createRadialGradient(x, y, 0, x, y, radius)
  halo.addColorStop(0, color)
  halo.addColorStop(1, color.slice(0, 7) + '00')
  g.fillStyle = halo
  g.fillRect(x - radius, y - radius, 2 * radius, 2 * radius)
}

function skyline(g, w, y, theme, palette, random) {
  const city = ['florence', 'palace', 'rain', 'deep'].includes(theme)
  const trees = ['grove', 'snow', 'hearth', 'moor'].includes(theme)
  const [, , , land, light] = palette
  if (city) {
    for (let x = -18; x < w; x += 14 + random() * 24) {
      const tower = random() > .82
      const height = 23 + random() * 60 + tower * 57 + 18 * Math.sin(x * .013)
      const top = y - height, size = 15 + random() * 26
      g.fillStyle = land
      g.fillRect(x, top, size, height + 20)
      if (theme === 'florence') {
        g.beginPath()
        g.arc(x + size / 2, top, size / 2, Math.PI, 2 * Math.PI)
        g.fill()
        g.fillRect(x + size / 2 - 1, top - size * .9, 2, size * .9)
      } else if (theme === 'palace') {
        g.beginPath()
        g.moveTo(x - 4, top)
        g.lineTo(x + size / 2, top - size * (tower ? 1.8 : .52))
        g.lineTo(x + size + 4, top)
        g.fill()
        g.fillStyle = light
        g.fillRect(x, top, size, 1.4)
      } else if (theme === 'rain') {
        for (let i = 0; i < size; i += 7) g.fillRect(x + i, top - 5, 4, 6)
      }
      if (theme !== 'deep') {
        for (let u = x + 5; u < x + size - 2; u += 8) {
          for (let v = top + 7; v < y; v += 15) {
            if (random() < .53) continue
            glow(g, u, v, 7, light + '70')
            g.fillStyle = light
            g.fillRect(u, v, 2.5, 5)
          }
        }
      }
    }
  }
  if (trees) {
    for (let i = 0; i < 950; i++) {
      const x = random() * w
      const size = (.5 + random()) * (58 + 34 * Math.sin(x * .018)) * (theme === 'moor' ? .34 : 1)
      g.fillStyle = land
      g.fillRect(x - 1, y - size, 2, size + 20)
      for (let j = 0; j < 5; j++) {
        const top = y - size + size * j * .153
        const r = size * (.062 + j * .024)
        g.beginPath()
        g.moveTo(x, top)
        g.lineTo(x - r, top + size * .37)
        g.lineTo(x + r, top + size * .37)
        g.fill()
      }
    }
  }
}

function panorama(theme, palette) {
  // One seamless, hand-drawn cylindrical sky. Only the distant skyline is painted.
  const random = randomStream(359)
  const [zenith, sky, horizon, land, light] = palette
  const orbit = theme === 'orbit', water = theme === 'deep'
  return painted(4096, 1280, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h)
    for (const [offset, color] of [[0, zenith], [.295, sky], [.48, horizon], [.53, land], [.76, zenith], [1, zenith]]) {
      grad.addColorStop(offset, color)
    }
    g.fillStyle = grad
    g.fillRect(0, 0, w, h)
    for (let i = 0; i < (orbit ? 8000 : 2900); i++) {
      const x = random() * w, y = random() * h * (orbit ? 1 : .46)
      const r = random() ** 5 * 1.7 + .55
      if (r > 2) glow(g, x, y, 8, '#d0eaff77')
      g.fillStyle = random() > .42 ? '#fff4ddcd' : '#b6dcffa2'
      g.fillRect(x, y, r, r)
    }
    for (let i = 0; i < 2; i++) {
      const x = w * (.457 + i * .5), y = h * .335, radius = orbit ? 98 : 41
      glow(g, x, y, 250, light + '73')
      if (water) {
        g.fillStyle = '#abffff14'
        for (let j = 0; j < 14; j++) {
          const u = x + (random() - .5) * 600
          g.beginPath()
          g.moveTo(u, 0)
          g.lineTo(u - 240, 665)
          g.lineTo(u - 135, 665)
          g.lineTo(u + 27, 0)
          g.fill()
        }
        continue
      }
      glow(g, x, y, radius * 1.7, light + 'ac')
      g.save()
      g.translate(x, y)
      g.beginPath()
      g.arc(0, 0, radius, 0, Math.PI * 2)
      g.clip()
      const disc = g.createRadialGradient(-radius, -radius, 0, -radius, -radius, radius * 2.3)
      disc.addColorStop(0, '#ffffff')
      disc.addColorStop(.5, light)
      disc.addColorStop(1, orbit ? '#1e1141' : '#d7ab76')
      g.fillStyle = disc
      g.fillRect(-radius, -radius, 2 * radius, 2 * radius)
      for (let j = 0; j < 140; j++) {
        glow(g, (random() - .5) * radius * 2, (random() - .5) * radius * 2, random() * 12, '#75465f24')
      }
      g.restore()
      if (orbit) {
        g.lineWidth = 7
        g.strokeStyle = '#e9cdf294'
        g.beginPath()
        g.ellipse(x, y, 172, 22, -.35, -.87, Math.PI + .87)
        g.stroke()
      }
    }
    if (orbit) return
    for (let i = 0; i < 4; i++) {
      const phase = random() * 6
      g.fillStyle = land + ['44', '66', 'a6', 'ff'][i]
      g.beginPath()
      g.moveTo(0, h)
      for (let x = 0; x <= w; x += 2) {
        const a = x / w * 2 * Math.PI
        const ridge = 46 * Math.sin(a * 9 + phase) + 23 * Math.sin(a * 23) + 10 * Math.sin(a * 59 + phase)
          + 6 * Math.sin(a * 191) + 3 * random()
        g.lineTo(x, 555 + i * 35 - ridge * (3.85 - i) / 3)
      }
      g.lineTo(w, h)
      g.fill()
    }
    skyline(g, w, 657, theme, palette, random)
    const mist = g.createLinearGradient(0, 570, 0, 780)
    mist.addColorStop(0, horizon + '00')
    mist.addColorStop(.4, horizon + (theme === 'moor' ? '99' : '28'))
    mist.addColorStop(1, zenith)
    g.fillStyle = mist
    g.fillRect(0, 570, w, 210)
  })
}

function weather(group, theme, color) {
  const random = randomStream(1138)
  const rain = theme === 'rain', snow = theme === 'snow', orbit = theme === 'orbit'
  const count = rain ? 1250 : snow ? 850 : 235
  const positions = new Float32Array(count * 3)
  const seeds = Array.from({ length: count }, () => [random() * 18 - 9, random() * 9, random() * 18 - 9])
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.BufferAttribute(positions, 3))
  const map = painted(48, 48, g => {
    if (rain) {
      g.fillStyle = '#e3eeffb0'
      g.fillRect(23, 0, 2, 48)
    } else {
      glow(g, 24, 24, 24, color + '8a')
      glow(g, 24, 24, 11, color)
      g.fillStyle = '#fff'
      g.beginPath()
      g.arc(24, 24, snow ? 7 : 4, 0, 6.29)
      g.fill()
    }
  })
  const particles = new T.Points(geometry, new T.PointsMaterial({ size: rain ? .31 : snow ? .071 : .093,
    map, transparent: true, blending: T.AdditiveBlending, depthWrite: false }))
  particles.frustumCulled = false
  group.add(particles)
  return time => {
    for (let i = 0; i < count; i++) {
      const [x, y, z] = seeds[i]
      positions[i * 3] = x + (rain ? 0 : Math.sin(time * .51 + i) * .38)
      positions[i * 3 + 1] = rain || snow ? 8 - ((y + time * (rain ? 6.5 : .54)) % 9)
        : orbit ? y - 4 : .15 + y * .37 + Math.sin(i + time * .64) * .24
      positions[i * 3 + 2] = z + Math.cos(time * .31 + i) * .27
    }
    geometry.attributes.position.needsUpdate = true
  }
}

function fire(group) {
  const logs = new T.MeshPhongMaterial({ color: 0x6c3924 })
  for (let i = 0; i < 5; i++) mesh(group, new T.CylinderGeometry(.12, .1, 1.65, 10), logs, -2.6, -.04, -5)
    .rotation.set(.2, i * 1.24, Math.PI / 2)
  const light = new T.PointLight(0xff9e36, 8, 9)
  light.position.set(-2.6, .6, -5)
  group.add(light)
  const flames = Array.from({ length: 11 }, (_, i) => mesh(group, new T.OctahedronGeometry(.17),
    new T.MeshBasicMaterial({ color: i % 2 ? 0xff7727 : 0xffd768 }), -2.6 + Math.sin(i) * .33, .3, -5 + Math.cos(i) * .32))
  return time => {
    light.intensity = 9 + Math.sin(time * 11)
    flames.forEach((f, i) => {
      f.scale.y = 1.7 + .66 * Math.sin(i * 53 + time * 7)
      f.rotation.z = Math.sin(i + time * 5) * .24
    })
  }
}

export function scenery(scene, theme) {
  const group = new T.Group()
  const palette = palettes[theme]
  const [zenith, , horizon, land, light] = palette
  scene.add(group)
  scene.background = new T.Color(zenith)
  scene.fog = new T.FogExp2(land, theme === 'moor' ? .056 : theme === 'deep' ? .048 : .024)
  const sky = mesh(group, new T.CylinderGeometry(47, 47, 92, 100, 1, true),
    new T.MeshBasicMaterial({ map: panorama(theme, palette), side: T.BackSide, fog: false }))
  if (theme !== 'orbit') {
    mesh(group, new T.CircleGeometry(44, 64), new T.MeshPhongMaterial({ color: land, specular: new T.Color(horizon).multiplyScalar(.24),
      shininess: 44 }), 0, -.36, 0).rotation.x = -Math.PI / 2
    const pillar = new T.MeshPhongMaterial({ color: land, flatShading: true })
    const random = randomStream(559)
    const grove = ['grove', 'snow', 'hearth', 'moor'].includes(theme)
    const count = grove ? 120 : 35
    const geo = grove ? new T.ConeGeometry(.88, 3.1, 7) : new T.CylinderGeometry(.32, .41, 4, 12)
    const clusters = new T.InstancedMesh(geo, pillar, count)
    const dummy = new T.Object3D()
    for (let i = 0; i < count; i++) {
      const a = i * 6.283 / count, distance = 12 + random() * 13
      const scale = .5 + random() * .85
      dummy.scale.setScalar(scale)
      dummy.position.set(distance * Math.sin(a), scale * (grove ? 1.5 : 1.8) - .52, distance * Math.cos(a))
      if (theme === 'deep') dummy.rotation.z = random() * .54
      dummy.updateMatrix()
      clusters.setMatrixAt(i, dummy.matrix)
    }
    group.add(clusters)
  }
  const sparks = weather(group, theme, light)
  const flames = theme === 'hearth' && fire(group)
  return {
    update(time, camera) {
      sky.position.copy(camera.position)
      sparks(time)
      if (flames) flames(time)
    },
    dispose() {
      scene.remove(group)
      group.traverse(o => { if (o.isInstancedMesh) o.dispose() })
      release(group)
    },
  }
}
