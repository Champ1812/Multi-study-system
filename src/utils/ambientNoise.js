let audioContext
let source
let masterGain

function createNoiseBuffer(context, type) {
  const frameCount = context.sampleRate * 2
  const buffer = context.createBuffer(1, frameCount, context.sampleRate)
  const data = buffer.getChannelData(0)
  let b0 = 0
  let b1 = 0
  let b2 = 0
  let b3 = 0
  let b4 = 0
  let b5 = 0
  let b6 = 0
  let brown = 0
  let peak = 0

  for (let i = 0; i < frameCount; i += 1) {
    const white = Math.random() * 2 - 1
    let sample = white
    if (type === 'pink') {
      b0 = 0.99886 * b0 + white * 0.0555179
      b1 = 0.99332 * b1 + white * 0.0750759
      b2 = 0.969 * b2 + white * 0.153852
      b3 = 0.8665 * b3 + white * 0.3104856
      b4 = 0.55 * b4 + white * 0.5329522
      b5 = -0.7616 * b5 - white * 0.016898
      sample = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11
      b6 = white * 0.115926
    } else if (type === 'brown') {
      brown = (brown + 0.02 * white) / 1.02
      sample = brown * 3.5
    }
    data[i] = sample
    peak = Math.max(peak, Math.abs(sample))
  }

  const scale = peak ? 0.8 / peak : 1
  for (let i = 0; i < frameCount; i += 1) data[i] *= scale
  return buffer
}

export async function startAmbientNoise(type, volume = 0.18) {
  if (type === 'off') {
    stopAmbientNoise()
    return
  }

  const AudioContext = window.AudioContext || window.webkitAudioContext
  if (!AudioContext) throw new Error('Ambient audio is not supported in this browser.')

  audioContext ||= new AudioContext()
  if (audioContext.state === 'suspended') await audioContext.resume()
  stopSource()

  source = audioContext.createBufferSource()
  masterGain = audioContext.createGain()
  source.buffer = createNoiseBuffer(audioContext, type)
  source.loop = true
  masterGain.gain.setValueAtTime(Math.max(0, Math.min(1, volume)), audioContext.currentTime)
  source.connect(masterGain)
  masterGain.connect(audioContext.destination)
  source.start()
}

export function setAmbientVolume(volume) {
  if (!audioContext || !masterGain) return
  masterGain.gain.setTargetAtTime(Math.max(0, Math.min(1, volume)), audioContext.currentTime, 0.04)
}

function stopSource() {
  if (!source) return
  source.stop()
  source.disconnect()
  masterGain?.disconnect()
  source = null
  masterGain = null
}

export function stopAmbientNoise() {
  stopSource()
}
