import { coords } from './score.js'

const instruments = {
  // octave, attack, decay, overtones
  p: [1, .012, 1.35, [1, .42, .12, .1]],
  n: [1, .11, 1.05, [1, .26, .2, .18, .08]],
  b: [2, .15, 1.4, [1, .12, .07]],
  r: [.5, .1, 1.65, [1, .6, .44, .26, .18, .1]],
  k: [.5, .03, 1.9, [1, .31, .14, .14, .1]],
  q: [1, .09, 1.65, [1, .57, .22, .15, .13]],
}

export function pitch(square) {
  const file = square.charCodeAt(0) - 97
  const degree = file + Number(square[1]) - 1
  const steps = [0, 2, 4, 7, 9][degree % 5] + Math.floor(degree / 5) * 12
  return 130.8128 * 2 ** (steps / 12)
}

// The context is created synchronously by a sound button, never by page load or a timer.
export function soundscape() {
  const context = new AudioContext()
  const gain = (to, value) => {
    const node = context.createGain()
    node.gain.value = value
    node.connect(to)
    return node
  }
  const compressor = context.createDynamicsCompressor()
  compressor.connect(context.destination)
  const master = gain(compressor, 0)
  const space = gain(master, 0)
  const music = gain(master, 0)
  const echo = context.createDelay()
  echo.delayTime.value = .235
  music.connect(echo)
  echo.connect(gain(master, .19))
  const noise = context.createBuffer(1, context.sampleRate * 3, context.sampleRate)
  const samples = noise.getChannelData(0)
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
  const waves = {}
  for (const [piece, [, , , harmonics]] of Object.entries(instruments)) {
    waves[piece] = context.createPeriodicWave(new Float32Array(harmonics.length + 1), new Float32Array([0, ...harmonics]))
  }
  const bed = context.createBufferSource()
  const wind = context.createBiquadFilter()
  const background = gain(space, 0)
  bed.buffer = noise
  bed.loop = true
  bed.connect(wind).connect(background)
  bed.start()
  let mix = {}
  let environment = 'grove'
  let silent = false
  let nextAmbient = 0
  function adjust() {
    const t = context.currentTime
    master.gain.setTargetAtTime(mix.volume ?? .6, t, .025)
    space.gain.setTargetAtTime(mix.spatial ? 1 : 0, t, .035)
    music.gain.setTargetAtTime(mix.music ? 1 : 0, t, .035)
    const rain = environment === 'rain'
    wind.frequency.setTargetAtTime(rain ? 2300 : environment === 'deep' ? 190 : 450, t, .25)
    background.gain.cancelScheduledValues(t)
    background.gain.setTargetAtTime(silent || environment === 'orbit' ? 0 : rain ? .114 : .16, t, .23)
  }

  function envelope(target, start, attack, length, volume) {
    const channel = gain(target, 0)
    channel.gain.setValueAtTime(.0001, start)
    channel.gain.exponentialRampToValueAtTime(volume, start + attack)
    channel.gain.exponentialRampToValueAtTime(.0001, start + length)
    return channel
  }

  function note(to, hz, t, length, volume, type = 'sine', attack = .009, end = hz) {
    const source = context.createOscillator()
    if (waves[type]) source.setPeriodicWave(waves[type])
    else source.type = type
    source.frequency.setValueAtTime(hz, t)
    source.frequency.exponentialRampToValueAtTime(end, t + length)
    source.connect(envelope(to, t, attack, length, volume))
    source.start(t)
    source.stop(t + length + .01)
  }

  function rustle(to, hz, t, length, volume, attack) {
    const source = context.createBufferSource()
    source.buffer = noise
    const filter = context.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.value = hz
    source.connect(filter).connect(envelope(to, t, attack, length, volume))
    source.start(t, .15, length)
  }

  function melody(move, t) {
    const kind = move.promotion || move.piece
    const [octave, attack, length] = instruments[kind]
    const hz = pitch(move.to) * octave
    note(music, hz, t, length, .21, kind, attack)
    note(music, hz * 2.003, t, length * .74, .045, 'sine', .007)
    if (kind === 'q' || move.captured) {
      note(music, hz * 1.5, t + .073, length, .115, 'n', .06)
      note(music, hz * 2, t + .15, length, .086, 'p')
    }
    if (/[+#]$/.test(move.san)) note(music, 167, t, .49, .28, 'sine', .006, 42)
  }

  function place(square, target, start, length) {
    const panner = context.createPanner()
    panner.panningModel = 'HRTF'
    panner.distanceModel = 'inverse'
    panner.refDistance = 1.5
    panner.rolloffFactor = .35
    const [x, z] = coords(square)
    const [endX, endZ] = coords(target)
    panner.positionX.setValueAtTime(x, start)
    panner.positionZ.setValueAtTime(z, start)
    panner.positionY.value = .3
    panner.positionX.linearRampToValueAtTime(endX, start + length)
    panner.positionZ.linearRampToValueAtTime(endZ, start + length)
    panner.connect(space)
    return panner
  }

  function foley(move, duration, t) {
    const target = place(move.from, move.to, t, duration)
    const hit = t + duration
    if (move.piece === 'n') {
      for (const offset of [0, .17, .57, .71]) {
        const beat = t + duration * offset
        note(target, 213, beat, .11, .33, 'triangle', .002, 82)
        rustle(target, 1240, beat, .09, .55, .002)
      }
    } else if (move.piece === 'r' || move.isKingsideCastle() || move.isQueensideCastle()) {
      note(target, 84, t, duration + .25, .32, 'triangle', .063, 39)
      rustle(target, 359, t, duration, .72, .04)
    } else {
      rustle(target, move.piece === 'b' ? 1450 : 680, t, duration, .38, duration * .35)
      if (move.piece === 'b') note(target, 760, t, duration, .065, 'sine', .12, 330)
    }
    note(target, move.captured ? 130 : 204, hit, .27, .46, 'triangle', .004, 63)
    rustle(target, move.captured ? 2400 : 900, hit, .17, move.captured ? .91 : .55, .004)
    if (move.san.endsWith('#')) {
      silent = true
      background.gain.setTargetAtTime(0, hit, .08)
      return
    }
    if (move.san.endsWith('+')) {
      for (const offset of [.15, .34, .86, 1.05]) note(space, 104, hit + offset, .23, .32, 'sine', .025, 46)
    }
  }

  return {
    set(value) {
      if (context.state === 'suspended') context.resume().catch(() => {})
      mix = value
      adjust()
    },
    theme(value, mate) {
      if (value === environment && silent === mate) return
      environment = value
      silent = mate
      adjust()
    },
    listen(camera, forward, walking) {
      if (!mix.spatial) return
      const t = context.currentTime
      if (walking && !silent && t > nextAmbient) {
        const square = ['a6', 'h3', 'g7', 'c2'][Math.floor(Math.random() * 4)]
        const source = place(square, square, t, .1)
        nextAmbient = t + 4 + Math.random() * 4
        if (environment === 'rain' || environment === 'hearth') {
          nextAmbient = t + .18 + Math.random() * .56
          rustle(source, environment === 'rain' ? 3800 : 1780, t, .091, .16, .002)
        } else if (environment === 'grove') {
          for (let i = 0; i < 3; i++) note(source, 2230, t + i * .18, .16, .021, 'sine', .025, 2750)
        } else if (environment !== 'orbit') {
          const hz = environment === 'deep' ? 130 : pitch(square)
          note(source, hz, t, 3, .058, 'sine', .64, hz * (environment === 'deep' ? 1.46 : 1))
          note(source, hz * 1.5, t + .32, 2.6, .045, 'sine', .51)
        }
      }
      const listener = context.listener
      const { x, y, z } = camera.position
      if (!listener.forwardX) {
        listener.setPosition(x, y, z)
        listener.setOrientation(forward.x, forward.y, forward.z, 0, 1, 0)
        return
      }
      for (const axis of ['X', 'Y', 'Z']) {
        listener['position' + axis].value = camera.position[axis.toLowerCase()]
        listener['forward' + axis].value = forward[axis.toLowerCase()]
      }
    },
    move(move, duration) {
      const t = context.currentTime + .015
      if (mix.music) melody(move, t)
      if (mix.spatial) foley(move, duration, t)
    },
    chime(success) {
      if (mix.music || mix.spatial) {
        note(master, success ? 523 : 140, context.currentTime, .48, .11, 'sine', .02, success ? 784 : 90)
      }
    },
    visibility(hidden) {
      if (hidden) context.suspend().catch(() => {})
      else context.resume().catch(() => {})
    },
    close() { context.close().catch(() => {}) },
  }
}
