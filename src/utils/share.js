function bytesToBase64Url(bytes) {
  let binary = ''
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function utf8TextToBase64Url(text) {
  return btoa(unescape(encodeURIComponent(text)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '')
}

export async function encodeSharePayload(value) {
  const json = JSON.stringify(value)
  const bytes = new TextEncoder().encode(json)
  if (typeof CompressionStream === 'undefined') return utf8TextToBase64Url(json)
  try {
    const compressed = await new Response(
      new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip')),
    ).arrayBuffer()
    return `gz.${bytesToBase64Url(new Uint8Array(compressed))}`
  } catch {
    return utf8TextToBase64Url(json)
  }
}

export async function decodeSharePayload(value) {
  const compressed = value.startsWith('gz.')
  if (compressed && typeof DecompressionStream === 'undefined') {
    throw new Error('Compressed deck links require a modern browser.')
  }
  const encoded = compressed ? value.slice(3) : value
  const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '='))
  const bytes = Uint8Array.from(binary, character => character.charCodeAt(0))
  const raw = compressed
    ? await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    : bytes
  return JSON.parse(new TextDecoder().decode(raw))
}

export async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return
    } catch {
      // Continue with the browser-compatible fallback.
    }
  }
  const field = document.createElement('textarea')
  field.value = text
  field.setAttribute('readonly', '')
  field.style.position = 'fixed'
  field.style.opacity = '0'
  document.body.append(field)
  field.select()
  const copied = document.execCommand('copy')
  field.remove()
  if (!copied) throw new Error('Clipboard access is unavailable. Select and copy the code manually.')
}
