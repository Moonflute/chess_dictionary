import * as T from 'three'
import { board, pieces, release } from './models.js'
import { scenery } from './scenery.js'
import { beams, gates, lantern, marker } from './effects.js'
import { animation, coords } from './score.js'
import { levels } from './maze.js'

const clamp = T.MathUtils.clamp
const ease = v => v * v * (3 - 2 * v)
const home = new T.Vector3(0, .28, 0)

export function createStage(canvas, actions) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: false })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(65, 1, .032, 120)
  const ray = new T.Raycaster()
  const look = new T.Vector3()
  const target = new T.Vector3()
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const light = new T.DirectionalLight(0xffe3c1, 2.2)
  light.position.set(-5, 9, 4)
  light.castShadow = true
  Object.assign(light.shadow.camera, { left: -6.4, right: 6.4, top: 6.4, bottom: -6.4, near: .1, far: 25 })
  light.shadow.mapSize.set(1024, 1024)
  light.shadow.normalBias = .014
  light.shadow.bias = -.0003
  const rim = new T.DirectionalLight(0x99ccff, 3.4)
  rim.position.set(3, 3, -6)
  scene.add(new T.HemisphereLight(0xe1efff, 0x9085ac, 1.34), light, rim)
  const table = board(scene)
  const models = pieces()
  const men = new T.Group(), overlay = new T.Group(), porch = new T.Group()
  const sparks = new T.Points(new T.BufferGeometry(), new T.PointsMaterial({
    color: 0xffcf75, size: .046, transparent: true, blending: T.AdditiveBlending, depthWrite: false,
  }))
  sparks.geometry.setAttribute('position', new T.BufferAttribute(new Float32Array(3 * 48), 3))
  sparks.frustumCulled = false
  sparks.visible = false
  scene.add(men, overlay, porch, sparks)
  const keys = new Set()
  const eye = new T.Vector3()
  let state, environment, doors = [], pawn, motion, drag, audio
  let yaw = 0, pitch = 0, distance = 1, time = 0, walking = 0, portalBusy = false
  let stick = [0, 0]
  const clock = () => performance.now() / 1000
  let last = clock()
  const abort = new AbortController()
  const on = (element, name, fn) => element.addEventListener(name, fn, { signal: abort.signal })

  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas
    if (!w || !h) return
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.65, Math.sqrt(2400000 / (w * h))))
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  resize()

  function resetCamera() {
    const flipped = state.orientation === 'black'
    yaw = flipped ? Math.PI : 0
    pitch = 0
    distance = 1
    walking = 0
    drag = null
    keys.clear()
    stick = [0, 0]
    if (state.mode === 'doors') {
      yaw = 0
      pitch = -.016
      eye.set(0, 1.02, 8.93)
      portalBusy = false
    } else if (state.view === 'orbit') {
      pitch = state.mode === 'maze' ? 1.33 : .81
      if (state.mode === 'maze') yaw = 0
      else yaw += .12
    } else if (state.view === 'piece') {
      const p = state.frame.pieces.find(p => p.square === state.selected)
      yaw = p?.color === 'b' ? Math.PI : 0
      pitch = -.18
    } else {
      const sign = flipped ? -1 : 1
      eye.set(-1 * sign, .465, 1.5 * sign)
      yaw -= .31
      pitch = .032
    }
  }

  function place(group, square) {
    const [x, z] = coords(square)
    group.position.set(x, 0, z)
  }

  function buildPieces(previous, now) {
    const { frame, mode, selected, view } = state
    const move = frame.move
    const forward = move && previous?.frame.fen === move.before && previous.mode === mode && mode !== 'maze'
    men.clear()
    sparks.visible = false
    motion = null
    if (forward) {
      const duration = Math.min(1.12, (move.captured || move.piece === 'n' ? .86 : .58) / state.speed)
      audio?.move(move, duration)
      motion = { ...animation(move), start: now, duration, move, active: !reduced }
    }
    for (const p of frame.pieces) {
      const model = models.make(p)
      place(model, p.square)
      model.visible = view !== 'piece' || p.square !== selected
      men.add(model)
      if (motion?.active) {
        if (p.square === move.to) {
          motion.actor = model
          if (move.promotion) {
            motion.pawn = models.make({ ...p, type: 'p' })
            men.add(motion.pawn)
          }
        }
        if (p.square === motion.rook?.[1]) motion.tower = model
      }
    }
    if (motion?.active && motion.captured) {
      motion.victim = models.make(previous.frame.pieces.find(p => p.square === motion.captured))
      place(motion.victim, motion.captured)
      sparks.position.copy(motion.victim.position)
      men.add(motion.victim)
    }
    renderer.shadowMap.needsUpdate = true
  }

  function set(next) {
    const prev = state
    state = next
    const { mode, view, theme, frame, selected, maze, range, warning, options } = state
    const reset = prev?.mode !== mode || prev.view !== view || prev.selected !== selected ||
      prev.reset !== next.reset || (mode === 'doors' && options !== prev.options)
    if (next.panel || next.dark !== prev?.dark) stop()
    if (theme !== prev?.theme) {
      environment?.dispose()
      environment = scenery(scene, theme)
      table.finish(theme === 'hearth')
      const warm = ['hearth', 'florence', 'palace'].includes(theme)
      rim.color.set(warm ? 0xffb266 : 0x99ccff)
      light.color.set(theme === 'deep' ? 0x92fff1 : warm ? 0xffd7a0 : 0xffe3c1)
    }
    if (reset) resetCamera()
    if (prev?.mode !== mode || prev?.options !== options) {
      release(porch)
      doors = mode === 'doors' ? gates(porch, options) : []
    }
    if (reset || prev?.frame !== frame) {
      audio?.theme(theme, frame.mate)
      buildPieces(prev, clock())
    } else if (prev.theme !== theme) audio?.theme(theme, frame.mate)
    if (prev?.frame !== frame || reset || prev?.range !== range || prev?.warning !== warning) {
      release(overlay)
      pawn = null
      if (mode === 'maze') {
        pawn = lantern(overlay, maze.square, levels[maze.level].goal)
        if (warning) beams(overlay, { squares: warning, rays: [] }, 0xff9b27)
      } else if (frame.move) {
        for (const sq of [frame.move.from, frame.move.to]) marker(overlay, sq, 0xffdb82)
      }
      if (range) beams(overlay, range, selected ? 0x2aeacb : 0xff254d)
      if (selected) marker(overlay, selected, 0x62ffd6, .45)
    }
  }

  function animate(now) {
    if (motion?.victim) {
      const age = (now - motion.start - motion.duration * .62) / Math.min(.75, motion.duration)
      sparks.visible = age > 0 && age < 1
      if (sparks.visible) {
        const dots = sparks.geometry.attributes.position
        for (let i = 0; i < dots.count; i++) {
          const radius = (.45 + i % 7 * .13) * age
          const y = .3 + (1.9 + i % 5 * .72) * age - 4.9 * age * age
          dots.setXYZ(i, Math.cos(i * 2.4) * radius, y, Math.sin(i * 2.4) * radius)
        }
        dots.needsUpdate = true
        sparks.material.opacity = 1 - age
      }
    }
    if (!motion?.active) return
    const { start, duration, move, actor, pawn, tower, rook, victim } = motion
    const t = clamp((now - start) / duration, 0, 1)
    const v = ease(t)
    const [x, z] = coords(move.from)
    const [u, w] = coords(move.to)
    const knight = move.piece === 'n'
    const height = knight ? .98 : tower ? 1.13 : .106
    const leap = 4 * height * t * (1 - t)
    actor.position.set(x + (u - x) * v, leap, z + (w - z) * v)
    if (knight) actor.rotation.z = .16 * Math.sin(t * Math.PI * 2)
    if (tower) {
      const [a] = coords(rook[0]), [b] = coords(rook[1])
      tower.position.x = a + (b - a) * v
    }
    if (victim) {
      const sink = ease(clamp((t - .47) / .34, 0, 1))
      victim.position.y = -1.55 * sink
      victim.scale.setScalar(1 - sink)
    }
    if (pawn) {
      pawn.position.copy(actor.position)
      const growth = clamp((t - .72) / .28, 0, 1)
      pawn.scale.setScalar(1 - growth)
      actor.scale.setScalar(growth)
    }
    if (t === 1) {
      if (victim) men.remove(victim)
      if (pawn) men.remove(pawn)
      motion.active = false
    }
    renderer.shadowMap.needsUpdate = true
  }

  function walk(dt) {
    let x = Number(keys.has('KeyD')) - Number(keys.has('KeyA')) + stick[0]
    let z = Number(keys.has('KeyS')) - Number(keys.has('KeyW')) + stick[1]
    const amount = Math.hypot(x, z)
    const speed = dt * (keys.has('ShiftLeft') ? 3.1 : 1.8) / Math.max(1, amount)
    x *= speed
    z *= speed
    eye.x += x * Math.cos(yaw) + z * Math.sin(yaw)
    eye.z += z * Math.cos(yaw) - x * Math.sin(yaw)
    if (amount) walking += dt * 8
    if (state.mode === 'doors') {
      eye.x = clamp(eye.x, -4.35, 4.35)
      eye.z = clamp(eye.z, 5.59, 10.22)
      const i = doors.findIndex(d => Math.abs(d.x - eye.x) < .58)
      if (eye.z <= 5.74 && i >= 0 && !portalBusy) {
        portalBusy = true
        actions.enter(i)
      }
      return
    }
    for (const man of men.children) {
      const dx = eye.x - man.position.x, dz = eye.z - man.position.z
      const len = Math.hypot(dx, dz)
      if (len < .37) {
        eye.x = man.position.x + (len ? dx / len : 1) * .37
        eye.z = man.position.z + (len ? dz / len : 0) * .37
      }
    }
    eye.x = clamp(eye.x, -4.06, 4.06)
    eye.z = clamp(eye.z, -4.06, 4.06)
    eye.y = .465 + (reduced || !amount ? 0 : .015 * Math.sin(walking))
  }

  function compose(now, dt) {
    const { view, mode, selected, frame } = state
    const aspect = camera.aspect
    const portrait = 1 / Math.min(1, aspect)
    const maze = mode === 'maze'
    const gateFov = T.MathUtils.radToDeg(2 * Math.atan(.88 / aspect))
    const film = import.meta.env.DEV && mode === 'film'
    const fov = film ? 46 : mode === 'doors' ? clamp(gateFov, 62, 140) : view === 'orbit' ? 46 : 74
    if (camera.fov !== fov) {
      camera.fov = fov
      camera.updateProjectionMatrix()
    }
    if (film) {
      const m = frame.move
      const [x, z] = m ? coords(m.to) : [0, 0]
      const a = motion ? clamp((now - motion.start) / motion.duration, 0, 1) : 1
      const [u, w] = m ? coords(m.from) : [0, 0]
      const focus = m?.captured || frame.check ? .9 : .55
      const easeIn = reduced ? 1 : ease(a)
      const h = reduced ? 0 : Math.sin(time * .18) * .47
      const angle = h + (state.orientation === 'black' ? Math.PI : 0)
      const radius = (!m ? 10.2 : focus > .6 ? 4.45 : 7.4) * Math.min(portrait, 2)
      target.set((u + (x - u) * easeIn) * focus, .46, (w + (z - w) * easeIn) * focus)
      if (frame.check) {
        const king = frame.pieces.find(p => p.color === frame.turn && p.type === 'k')
        const [kx, kz] = coords(king.square)
        const cut = ease(clamp((a - .65) / .35, 0, 1))
        target.x += (kx - target.x) * cut * .66
        target.z += (kz - target.z) * cut * .66
      }
      camera.position.set(target.x + Math.sin(angle) * radius,
        radius * (m?.piece === 'n' ? .58 : .78), target.z + Math.cos(angle) * radius)
      camera.lookAt(target)
    } else if (view === 'orbit') {
      // Leave space for the playback bar and the maze objective in short windows.
      const h = canvas.clientHeight
      const w = canvas.clientWidth
      const inset = maze ? (w > 1140 ? 119 : h < 591 ? 95 : 165) : (h < 591 ? 104 : 142)
      const fitHeight = Math.min(1.7, (maze ? .35 : .39) / Math.max(.1, .5 - inset / h))
      const radius = (maze ? 12.8 : 13.8) * Math.max(1, fitHeight, portrait * .91) * distance
      camera.position.set(Math.sin(yaw) * Math.cos(pitch) * radius, Math.sin(pitch) * radius,
        Math.cos(yaw) * Math.cos(pitch) * radius)
      camera.lookAt(home)
    } else {
      if (view === 'piece' && selected) {
        const [x, z] = coords(selected)
        const piece = frame.pieces.find(p => p.square === selected)
        eye.set(x, ({ k: 1.38, q: 1.27, b: 1.06, n: .97, p: .64, r: .86 })[piece?.type] || .7, z)
      } else if (maze) {
        const [x, z] = coords(state.maze.square)
        eye.set(x, .62, z)
        pitch = -.27
      } else walk(dt)
      camera.position.copy(eye)
      camera.rotation.set(pitch, yaw, 0, 'YXZ')
    }
  }

  function rotate(dx, dy) {
    if (state.mode === 'film' || state.mode === 'maze') return
    const orbit = state.view === 'orbit'
    yaw -= dx
    pitch = orbit ? clamp(pitch + dy, .13, 1.553) : clamp(pitch - dy, -1.39, .81)
  }

  function render() {
    if (!state || document.hidden) return
    const now = clock()
    const dt = Math.min(.07, now - last)
    last = now
    time += dt
    rotate((Number(keys.has('ArrowRight')) - Number(keys.has('ArrowLeft'))) * dt * 1.9,
      (Number(keys.has('ArrowDown')) - Number(keys.has('ArrowUp'))) * dt * 1.55)
    animate(now)
    compose(now, dt)
    for (const d of doors) d.curtain.uniforms.clock.value = reduced ? 0 : time
    if (pawn) {
      pawn.visible = state.view === 'orbit'
      pawn.position.y = .29 + Math.sin(time * 3) * .05
    }
    if (import.meta.env.DEV && state.mode === 'film' && state.frame.mate && !reduced) {
      const loser = men.children.find(m => m.userData.type === 'k' && m.userData.color === state.frame.turn)
      if (loser && loser.rotation.z < 1.54 && !motion?.active) {
        loser.rotation.z = Math.min(1.54, loser.rotation.z + dt * 2.4)
        loser.position.y = Math.sin(loser.rotation.z) * .29
        renderer.shadowMap.needsUpdate = true
      }
    }
    audio?.listen(camera, camera.getWorldDirection(look), state.mode === 'walk' && !state.playing)
    if (state.dark) return
    environment.update(reduced ? 0 : time, camera)
    renderer.render(scene, camera)
  }

  function pick(e) {
    if (state.mode === 'maze' || state.mode === 'film') return
    const rect = canvas.getBoundingClientRect()
    ray.setFromCamera({ x: 2 * (e.clientX - rect.left) / rect.width - 1,
      y: 1 - 2 * (e.clientY - rect.top) / rect.height }, camera)
    if (state.mode === 'doors') {
      const i = doors.findIndex(d => ray.intersectObject(d.door).length > 0)
      if (i >= 0) actions.enter(i)
    } else {
      const hit = ray.intersectObjects(men.children.filter(o => o.visible), true)
        .find(h => !h.object.material.transparent)
      if (hit) actions.choose(hit.object.parent.userData.square)
    }
  }
  on(canvas, 'pointerdown', e => {
    if (e.button !== 0 || drag) return
    canvas.focus({ preventScroll: true })
    canvas.setPointerCapture(e.pointerId)
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, length: 0 }
  })
  on(canvas, 'pointermove', e => {
    if (drag?.id !== e.pointerId) return
    const x = e.clientX - drag.x, y = e.clientY - drag.y
    rotate(x * .005, y * .005)
    drag.length += Math.hypot(x, y)
    drag.x = e.clientX
    drag.y = e.clientY
  })
  on(canvas, 'pointerup', e => {
    if (drag?.id !== e.pointerId) return
    if (drag.length < 6) pick(e)
    drag = null
  })
  on(canvas, 'lostpointercapture', () => { drag = null })
  on(canvas, 'wheel', e => {
    if (state.view === 'orbit' && state.mode === 'walk') {
      e.preventDefault()
      distance = clamp(distance * Math.exp(.001 * e.deltaY), .37, 1.64)
    }
  })
  on(window, 'keydown', e => {
    if (e.target.closest('select, input, textarea') || !state || state.panel || e.altKey || e.metaKey || e.ctrlKey) return
    const moves = { ArrowRight: 1, ArrowUp: -8, ArrowLeft: -1, ArrowDown: 8, KeyW: -8, KeyS: 8, KeyA: -1, KeyD: 1 }
    if (!(e.code in moves) && e.code !== 'ShiftLeft') return
    e.preventDefault()
    if (state.mode === 'maze') {
      if (!e.repeat && moves[e.code]) actions.step(moves[e.code])
    } else keys.add(e.code)
  })
  on(window, 'keyup', e => keys.delete(e.code))
  function stop() { keys.clear(); stick = [0, 0]; drag = null }
  on(window, 'blur', stop)
  on(document, 'visibilitychange', () => {
    stop()
    audio?.visibility(document.hidden)
    if (document.hidden) actions.pause()
  })
  on(canvas, 'webglcontextlost', e => { e.preventDefault(); actions.lost() })
  renderer.setAnimationLoop(render)
  return {
    set,
    stick(x, z) { stick = [x, z] },
    sound(controller) {
      audio = controller
      audio.theme(state.theme, state.frame.mate)
    },
    destroy() {
      abort.abort()
      observer.disconnect()
      renderer.setAnimationLoop(null)
      environment?.dispose()
      men.clear()
      models.dispose()
      table.dispose()
      release(scene)
      light.shadow.dispose()
      renderer.dispose()
    },
  }
}
