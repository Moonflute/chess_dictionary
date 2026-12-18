import * as T from 'three'
import { mesh, painted } from './models.js'
import { coords } from './score.js'

export const gateColors = ['#7de8db', '#ffd595', '#c6b3ff']

export function gates(group, options) {
  const metal = new T.MeshPhongMaterial({ color: 0xb58b56, specular: 0xffefc4 })
  const stone = new T.MeshPhongMaterial({ color: 0x20273a, specular: 0x93a6bd })
  mesh(group, new T.BoxGeometry(10, .18, 7), stone, 0, -.096, 7.28).receiveShadow = true
  for (let i = -4; i <= 4; i++) mesh(group, new T.BoxGeometry(.008, .002, 7), metal, i, 0, 7.28)
  const doors = []
  for (const [i, option] of options.entries()) {
    const x = (i - (options.length - 1) / 2) * 1.91
    const door = new T.Group()
    door.position.set(x, 0, 5.48)
    door.userData.gate = i
    group.add(door)
    const glow = new T.MeshBasicMaterial({ color: gateColors[i] })
    for (const side of [-1, 1]) {
      const u = side * .68
      mesh(door, new T.CylinderGeometry(.088, .105, 1.3, 12), metal, u, .65)
      for (const h of [.126, 1.242]) mesh(door, new T.BoxGeometry(.265, .18, .24), stone, u, h)
      mesh(door, new T.BoxGeometry(.023, 1.3, .029), glow, side * .594, .65, .054)
      mesh(door, new T.BoxGeometry(.012, .004, 4.9), glow, u, .003, 2.44)
    }
    mesh(door, new T.TorusGeometry(.68, .086, 10, 44, Math.PI), metal, 0, 1.3)
    mesh(door, new T.TorusGeometry(.594, .016, 8, 44, Math.PI), glow, 0, 1.3, .054)
    mesh(door, new T.OctahedronGeometry(.112), glow, 0, 2.01)
    const shape = new T.Shape()
    shape.moveTo(-.61, 0)
    shape.lineTo(.61, 0)
    shape.lineTo(.61, 1.3)
    shape.absarc(0, 1.3, .61, 0, Math.PI, false)
    const curtain = new T.ShaderMaterial({
      uniforms: { clock: { value: 0 }, tint: { value: new T.Color(gateColors[i]) } },
      transparent: true, side: T.DoubleSide,
      vertexShader: `varying vec2 v;
        void main(){v=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 v; uniform float clock; uniform vec3 tint;
        void main(){
          float d=length(vec2(v.x, max(0.,v.y-1.3)));
          float wave=sin(24.*d+v.y*6.-clock*2.+sin(v.y*5.+clock))*0.5+0.5;
          float power=.14+.65*pow(d/.61,3.)+.24*wave;
          gl_FragColor=vec4(tint*power,.37+.5*power);
          #include <colorspace_fragment>
        }`,
    })
    mesh(door, new T.ShapeGeometry(shape), curtain)
    const map = painted(320, 130, g => {
      g.textAlign = 'center'
      g.fillStyle = '#ffffff'
      g.shadowColor = '#03112c'
      g.shadowBlur = 14
      g.font = 'bold 80px Georgia'
      g.fillText(option.san, 160, 92)
    })
    mesh(door, new T.PlaneGeometry(1.1, .45), new T.MeshBasicMaterial({ map, transparent: true }), 0, 1.26, .11)
    doors.push({ x, curtain, door })
  }
  return doors
}

export function marker(group, square, color, radius = .39) {
  const [x, z] = coords(square)
  mesh(group, new T.RingGeometry(radius - .031, radius, 48),
    new T.MeshBasicMaterial({ color, side: T.DoubleSide }), x, .022, z).rotation.x = -Math.PI / 2
}

export function beams(group, range, color) {
  const tile = new T.PlaneGeometry(.94, .94).rotateX(-Math.PI / 2)
  const pad = new T.MeshBasicMaterial({ color, opacity: .42, transparent: true, depthWrite: false })
  const line = new T.MeshBasicMaterial({ color })
  const edge = new T.BoxGeometry(.98, .006, .013)
  for (const sq of range.squares) {
    const [x, z] = coords(sq)
    mesh(group, tile, pad, x, .012, z)
    for (const side of [-1, 1]) {
      mesh(group, edge, line, x, .016, z + side * .47)
      mesh(group, edge, line, x + side * .47, .016, z).rotation.y = Math.PI / 2
    }
  }
  const core = new T.MeshBasicMaterial({ color: 0xfff5de })
  const halo = new T.MeshBasicMaterial({ color, transparent: true, opacity: .4, depthWrite: false })
  for (const { from, to, length } of range.rays) {
    const [a, b] = coords(from)
    const [x, z] = coords(to)
    for (const [width, material] of [[.011, core], [.026, line], [.068, halo]]) {
      mesh(group, new T.BoxGeometry(width, width, length), material, (x + a) / 2, .108, (z + b) / 2)
        .rotation.y = Math.atan2(x - a, z - b)
    }
  }
}

export function lantern(group, square, goal) {
  const [x, z] = coords(square)
  const [u, v] = coords(goal)
  const beacon = new T.MeshBasicMaterial({ color: 0x65ffbd })
  marker(group, goal, 0x26ffae)
  mesh(group, new T.OctahedronGeometry(.2), beacon, u, .45, v)
  marker(group, square, 0xffce46)
  const orb = mesh(group, new T.SphereGeometry(.205, 18, 14), new T.MeshBasicMaterial({ color: 0xffdb59 }), x, .3, z)
  const light = new T.PointLight(0xffb543, 1.25, 1.6)
  light.position.set(0, .1, 0)
  orb.add(light)
  return orb
}
