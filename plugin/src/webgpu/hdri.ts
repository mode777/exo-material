import bundledHdriUrl from '../assets/hdri/kloppenheim_02_1k.hdr?url'

export const BUNDLED_HDRI_URL = bundledHdriUrl

export type HdriDecodeResult =
  | { ok: true; width: number; height: number; pixels: Float32Array }
  | { ok: false; error: string }

export type HdriTextureResult =
  | { ok: true; width: number; height: number; texture: GPUTexture; view: GPUTextureView }
  | { ok: false; error: string }

function decodeAscii(bytes: Uint8Array, start: number, end: number): string {
  let text = ''
  for (let index = start; index < end; index += 1) text += String.fromCharCode(bytes[index])
  return text
}

function readLine(bytes: Uint8Array, offset: number): { line: string; next: number } | null {
  if (offset >= bytes.length) return null
  let end = offset
  while (end < bytes.length && bytes[end] !== 10) end += 1
  if (end >= bytes.length) return null
  const rawEnd = end > offset && bytes[end - 1] === 13 ? end - 1 : end
  return { line: decodeAscii(bytes, offset, rawEnd), next: end + 1 }
}

function decodeScanline(
  bytes: Uint8Array,
  offset: number,
  width: number,
): { scanline: Uint8Array; next: number } | { error: string } {
  if (offset + 4 > bytes.length) return { error: 'scanline header is truncated' }
  const b0 = bytes[offset]
  const b1 = bytes[offset + 1]
  const b2 = bytes[offset + 2]
  const b3 = bytes[offset + 3]
  const isNewRle =
    b0 === 2 && b1 === 2 && (b2 & 0x80) === 0 && ((b2 << 8) | b3) === width && width >= 8
  if (!isNewRle) {
    if (offset + width * 4 > bytes.length) return { error: 'pixel data is truncated' }
    return {
      scanline: bytes.slice(offset, offset + width * 4),
      next: offset + width * 4,
    }
  }

  let cursor = offset + 4
  const scanline = new Uint8Array(width * 4)
  for (let channel = 0; channel < 4; channel += 1) {
    let x = 0
    while (x < width) {
      if (cursor >= bytes.length) return { error: 'RLE channel data is truncated' }
      const count = bytes[cursor]
      cursor += 1
      if (count === 0) return { error: 'RLE channel contains an empty run' }
      if (count > 128) {
        const run = count - 128
        if (cursor >= bytes.length) return { error: 'RLE run value is truncated' }
        const value = bytes[cursor]
        cursor += 1
        if (x + run > width) return { error: 'RLE run overflows the scanline' }
        for (let i = 0; i < run; i += 1) scanline[(x + i) * 4 + channel] = value
        x += run
      } else {
        if (cursor + count > bytes.length) return { error: 'RLE literal data is truncated' }
        if (x + count > width) return { error: 'RLE literal overflows the scanline' }
        for (let i = 0; i < count; i += 1) {
          scanline[(x + i) * 4 + channel] = bytes[cursor]
          cursor += 1
        }
        x += count
      }
    }
  }
  return { scanline, next: cursor }
}

export function decodeRadianceHdr(input: Uint8Array | ArrayBuffer): HdriDecodeResult {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input)
  const signature = readLine(bytes, 0)
  if (!signature) {
    return { ok: false, error: 'Bundled HDRI is empty or not a valid Radiance RGBE file.' }
  }
  if (
    !signature.line.startsWith('#?') ||
    (!signature.line.includes('RADIANCE') && !signature.line.includes('RGBE'))
  ) {
    return {
      ok: false,
      error: 'Bundled HDRI is not a Radiance RGBE file; expected a #?RADIANCE header.',
    }
  }

  let cursor = signature.next
  let line: string | null = null
  while (cursor < bytes.length) {
    const nextLine = readLine(bytes, cursor)
    if (!nextLine) {
      return { ok: false, error: 'Bundled HDRI header is truncated.' }
    }
    cursor = nextLine.next
    line = nextLine.line
    if (line.startsWith('FORMAT=')) {
      if (line.trim() !== 'FORMAT=32-bit_rle_rgbe') {
        return {
          ok: false,
          error: `Bundled HDRI uses unsupported format "${line.trim()}"; expected FORMAT=32-bit_rle_rgbe.`,
        }
      }
      continue
    }
    if (line.trim() === '') break
  }

  let resolutionLine: string
  if (line !== null && line.trim() === '') {
    const resolution = readLine(bytes, cursor)
    if (!resolution) {
      return { ok: false, error: 'Bundled HDRI is missing its resolution line.' }
    }
    resolutionLine = resolution.line.trim()
    cursor = resolution.next
  } else {
    resolutionLine = (line ?? '').trim()
  }

  const match = /^-Y\s+(\d+)\s+\+X\s+(\d+)$/.exec(resolutionLine)
  if (!match) {
    return {
      ok: false,
      error: `Bundled HDRI has an unsupported resolution line "${resolutionLine || '(missing)'}"; expected -Y height +X width.`,
    }
  }
  const height = Number(match[1])
  const width = Number(match[2])
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    width > 16384 ||
    height > 16384
  ) {
    return { ok: false, error: `Bundled HDRI resolution ${width}x${height} is invalid.` }
  }

  const scanlines: Uint8Array[] = []
  for (let y = 0; y < height; y += 1) {
    const decoded = decodeScanline(bytes, cursor, width)
    if ('error' in decoded) {
      return { ok: false, error: `Bundled HDRI pixel data is invalid: ${decoded.error}.` }
    }
    scanlines.push(decoded.scanline)
    cursor = decoded.next
  }

  const pixels = new Float32Array(width * height * 4)
  for (let y = 0; y < height; y += 1) {
    const scanline = scanlines[y]
    for (let x = 0; x < width; x += 1) {
      const source = x * 4
      const target = (x + y * width) * 4
      const red = scanline[source]
      const green = scanline[source + 1]
      const blue = scanline[source + 2]
      const exponent = scanline[source + 3]
      if (exponent === 0) {
        pixels[target] = 0
        pixels[target + 1] = 0
        pixels[target + 2] = 0
        pixels[target + 3] = 1
        continue
      }
      const scale = 2 ** (exponent - 136)
      pixels[target] = red * scale
      pixels[target + 1] = green * scale
      pixels[target + 2] = blue * scale
      pixels[target + 3] = 1
    }
  }
  return { ok: true, width, height, pixels }
}

const floatView = new DataView(new ArrayBuffer(4))

export function floatToHalf(value: number): number {
  floatView.setFloat32(0, value)
  const bits = floatView.getUint32(0)
  const sign = (bits >>> 16) & 0x8000
  const exponent = ((bits >>> 23) & 0xff) - 127
  let mantissa = bits & 0x7fffff
  if (exponent === 128) return sign | 0x7c00 | (mantissa !== 0 ? 0x200 : 0)
  if (exponent > 15) return sign | 0x7bff
  if (exponent < -14) {
    if (exponent < -24) return sign
    mantissa = (mantissa | 0x800000) >>> (-exponent - 14)
    return sign | (mantissa >>> 13)
  }
  return sign | ((exponent + 15) << 10) | (mantissa >>> 13)
}

export function encodeHalfRgba(pixels: Float32Array): Uint16Array<ArrayBuffer> {
  const half = new Uint16Array(new ArrayBuffer(pixels.length * 2))
  for (let index = 0; index < pixels.length; index += 1) {
    half[index] = floatToHalf(pixels[index])
  }
  return half
}

export function uploadRadianceHdr(device: GPUDevice, bytes: Uint8Array): HdriTextureResult {
  const decoded = decodeRadianceHdr(bytes)
  if (!decoded.ok) return decoded
  try {
    const half = encodeHalfRgba(decoded.pixels)
    const texture = device.createTexture({
      size: [decoded.width, decoded.height, 1],
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    })
    device.queue.writeTexture(
      { texture },
      half,
      { bytesPerRow: decoded.width * 8, rowsPerImage: decoded.height },
      { width: decoded.width, height: decoded.height, depthOrArrayLayers: 1 },
    )
    return {
      ok: true,
      width: decoded.width,
      height: decoded.height,
      texture,
      view: texture.createView(),
    }
  } catch (error) {
    return {
      ok: false,
      error: `Bundled HDRI could not be uploaded to WebGPU: ${error instanceof Error ? error.message : String(error)}.`,
    }
  }
}

export async function loadBundledHdri(fetchImpl: typeof fetch = fetch): Promise<Uint8Array> {
  let response: Response
  try {
    response = await fetchImpl(BUNDLED_HDRI_URL)
  } catch (error) {
    throw new Error(
      `Bundled HDRI asset could not be loaded from ${BUNDLED_HDRI_URL}: ${error instanceof Error ? error.message : String(error)}. Exo Material requires its bundled environment map and does not fetch a remote environment map at runtime.`,
      { cause: error },
    )
  }
  if (!response.ok) {
    throw new Error(
      `Bundled HDRI asset could not be loaded from ${BUNDLED_HDRI_URL} (HTTP ${response.status}). Exo Material requires its bundled environment map and does not fetch a remote environment map at runtime.`,
    )
  }
  try {
    return new Uint8Array(await response.arrayBuffer())
  } catch (error) {
    throw new Error(
      `Bundled HDRI asset could not be read from ${BUNDLED_HDRI_URL}: ${error instanceof Error ? error.message : String(error)}.`,
      { cause: error },
    )
  }
}
