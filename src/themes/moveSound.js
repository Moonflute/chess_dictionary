// A short wooden impact. Render it once at the device's sample rate, then
// reuse the same buffer for taps, drops, keyboard moves and promotions.
export function impact(sampleRate) {
  const samples = new Float32Array(Math.ceil(sampleRate * .095))
  let seed = 742
  for (let i = 0; i < samples.length; i++) {
    const t = i / sampleRate
    const phase = 2 * Math.PI * t
    seed = (Math.imul(seed,1664525) + 1013904223) >>> 0
    const noise = seed / 2147483648 - 1
    const contact = (.25 * noise + .17 * Math.sin(phase * 2320)) * Math.exp(-t * 670)
    const wood = .32 * Math.sin(phase * 836) * Math.exp(-t * 172)
      + .21 * Math.sin(phase * 421) * Math.exp(-t * 105)
      + .11 * Math.sin(phase * 215) * Math.exp(-t * 78)
    samples[i] = (contact + wood) * Math.min(1,t * 7200)
  }
  return samples
}

let context, buffer
export function playMoveSound() {
  // Start in the user gesture, including on iOS. A muted or unsupported
  // audio device must never interfere with a completed move.
  try {
    const Audio = window.AudioContext || window.webkitAudioContext
    if (!Audio) return
    if (!context || context.state === 'closed') {
      context = new Audio({ latencyHint:'interactive' })
      const samples = impact(context.sampleRate)
      buffer = context.createBuffer(1,samples.length,context.sampleRate)
      buffer.getChannelData(0).set(samples)
    }
    if (context.state !== 'running') context.resume().catch(() => {})
    const source = context.createBufferSource()
    source.buffer = buffer
    source.connect(context.destination)
    source.start()
  } catch { /* Web Audio may be disabled by the browser. */ }
}
