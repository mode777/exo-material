import {
  ACESFilmicToneMapping,
  DataTexture,
  EquirectangularReflectionMapping,
  HalfFloatType,
  LinearSRGBColorSpace,
  MeshStandardMaterial,
  NoColorSpace,
  RGBAFormat,
  SRGBColorSpace,
  SphereGeometry,
  Texture,
} from 'three'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_MAP_RGBA, PBR_MAPS } from '../graph/catalog'
import {
  SpherePreviewRenderer,
  type SphereDisplayRenderer,
  type SpherePmremGenerator,
} from './SpherePreviewRenderer'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function makeSyntheticHdr(): Uint8Array {
  const header = new TextEncoder().encode('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 2 +X 2\n')
  const pixels = new Uint8Array([
    128, 0, 0, 129,
    0, 128, 0, 129,
    0, 0, 128, 129,
    128, 128, 128, 129,
  ])
  const result = new Uint8Array(header.length + pixels.length)
  result.set(header, 0)
  result.set(pixels, header.length)
  return result
}

function fakeDisplayRenderer(): SphereDisplayRenderer {
  return {
    outputColorSpace: '',
    toneMapping: 0,
    toneMappingExposure: 0,
    setPixelRatio: vi.fn(),
    setSize: vi.fn(),
    render: vi.fn(),
    dispose: vi.fn(),
  }
}

function fakePmrem() {
  const environmentTexture = new Texture()
  const target = {
    texture: environmentTexture,
    dispose: vi.fn(),
  }
  const fromEquirectangular = vi.fn((texture: Texture) => {
    void texture
    return target
  })
  const dispose = vi.fn()
  const generator: SpherePmremGenerator = { fromEquirectangular, dispose }
  return { generator, target, environmentTexture, fromEquirectangular, dispose }
}

function createOptions(overrides: {
  renderer?: SphereDisplayRenderer
  pmrem?: ReturnType<typeof fakePmrem>
  loadHdri?: () => Promise<Uint8Array>
} = {}) {
  const renderer = overrides.renderer ?? fakeDisplayRenderer()
  const pmrem = overrides.pmrem ?? fakePmrem()
  const pmremFactory = vi.fn(() => pmrem.generator)
  const loadHdri = vi.fn(overrides.loadHdri ?? (async () => makeSyntheticHdr()))
  return {
    renderer,
    pmrem,
    pmremFactory,
    loadHdri,
    options: {
      rendererFactory: vi.fn(() => renderer),
      pmremFactory,
      loadHdri,
    },
  }
}

function fakeCanvas(): HTMLCanvasElement {
  return { width: 256, height: 256 } as unknown as HTMLCanvasElement
}

describe('SpherePreviewRenderer', () => {
  it('configures three.js color management, tone mapping, material and disposal', async () => {
    const setup = createOptions()
    const display = await SpherePreviewRenderer.create(fakeCanvas(), setup.options)

    expect(setup.renderer.outputColorSpace).toBe(SRGBColorSpace)
    expect(setup.renderer.toneMapping).toBe(ACESFilmicToneMapping)
    expect(setup.renderer.toneMappingExposure).toBe(1)
    expect(setup.renderer.setPixelRatio).toHaveBeenCalledWith(1)
    expect(setup.renderer.setSize).toHaveBeenCalledWith(256, 256, false)
    expect(display.material.roughness).toBe(1)
    expect(display.material.metalness).toBe(1)
    expect(display.material.aoMapIntensity).toBe(1)
    expect(display.material.normalScale.x).toBe(1)
    expect(display.material.normalScale.y).toBe(1)
    expect(display.mesh.geometry).toBe(display.geometry)
    expect(display.geometry.getAttribute('uv')).toBeDefined()
    expect(display.scene.environment).toBe(setup.pmrem.environmentTexture)

    const capturedHdr = setup.pmrem.fromEquirectangular.mock.calls[0][0] as DataTexture
    const materialDispose = vi.spyOn(display.material, 'dispose')
    const geometryDispose = vi.spyOn(display.geometry, 'dispose')
    const textureDisposes = Object.values(display.textures).map((texture) =>
      vi.spyOn(texture, 'dispose'),
    )
    const hdrDispose = vi.spyOn(capturedHdr, 'dispose')

    display.render()
    expect(setup.renderer.render).toHaveBeenCalledWith(display.scene, display.camera)
    display.dispose()
    display.dispose()

    for (const spy of textureDisposes) expect(spy).toHaveBeenCalledTimes(1)
    expect(materialDispose).toHaveBeenCalledTimes(1)
    expect(geometryDispose).toHaveBeenCalledTimes(1)
    expect(hdrDispose).toHaveBeenCalledTimes(1)
    expect(setup.pmrem.target.dispose).toHaveBeenCalledTimes(1)
    expect(setup.renderer.dispose).toHaveBeenCalledTimes(1)
  })

  it('builds a prefiltered environment from bundled local HDRI data without network fetch', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const setup = createOptions()
    const display = await SpherePreviewRenderer.create(fakeCanvas(), setup.options)

    expect(setup.loadHdri).toHaveBeenCalledTimes(1)
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(setup.pmremFactory).toHaveBeenCalledWith(setup.renderer)
    expect(setup.pmrem.generator.fromEquirectangular).toHaveBeenCalledTimes(1)
    expect(setup.pmrem.dispose).toHaveBeenCalledTimes(1)

    const hdrTexture = setup.pmrem.fromEquirectangular.mock.calls[0][0] as DataTexture
    expect(hdrTexture).toBeInstanceOf(DataTexture)
    expect(hdrTexture.image.width).toBe(2)
    expect(hdrTexture.image.height).toBe(2)
    expect(hdrTexture.mapping).toBe(EquirectangularReflectionMapping)
    expect(hdrTexture.flipY).toBe(true)
    expect(hdrTexture.colorSpace).toBe(LinearSRGBColorSpace)
    expect(hdrTexture.format).toBe(RGBAFormat)
    expect(hdrTexture.type).toBe(HalfFloatType)
    expect(hdrTexture.version).toBeGreaterThan(0)
    expect((hdrTexture.image.data as Uint16Array)[0]).toBe(0x3c00)
    expect(display.scene.environment).toBe(setup.pmrem.environmentTexture)
    display.dispose()
  })

  it('reports actionable errors for missing or invalid HDRI data and cleans up', async () => {
    const textureDispose = vi.spyOn(DataTexture.prototype, 'dispose')
    const materialDispose = vi.spyOn(MeshStandardMaterial.prototype, 'dispose')
    const geometryDispose = vi.spyOn(SphereGeometry.prototype, 'dispose')
    const missingSetup = createOptions({
      loadHdri: async () => {
        throw new Error('HDRI asset not found')
      },
    })
    await expect(
      SpherePreviewRenderer.create(fakeCanvas(), missingSetup.options),
    ).rejects.toThrow(
      /Bundled HDRI lighting asset is unavailable.*does not fetch a remote environment map at runtime/,
    )
    expect(missingSetup.renderer.dispose).toHaveBeenCalledTimes(1)
    expect(textureDispose).toHaveBeenCalled()
    expect(materialDispose).toHaveBeenCalledTimes(1)
    expect(geometryDispose).toHaveBeenCalledTimes(1)

    const invalidSetup = createOptions({
      loadHdri: async () => new TextEncoder().encode('not an hdr'),
    })
    await expect(
      SpherePreviewRenderer.create(fakeCanvas(), invalidSetup.options),
    ).rejects.toThrow(
      /Radiance RGBE.*does not fetch a remote environment map at runtime/,
    )
    expect(invalidSetup.renderer.dispose).toHaveBeenCalledTimes(1)

    const pmremSetup = createOptions()
    pmremSetup.pmrem.fromEquirectangular.mockImplementation(() => {
      throw new Error('prefilter failed')
    })
    await expect(
      SpherePreviewRenderer.create(fakeCanvas(), pmremSetup.options),
    ).rejects.toThrow(/prefiltered environment map/)
    expect(pmremSetup.renderer.dispose).toHaveBeenCalledTimes(1)
  })

  it('creates linear/sRGB default textures and overrides connected maps', async () => {
    const setup = createOptions()
    const display = await SpherePreviewRenderer.create(fakeCanvas(), setup.options)

    for (const map of PBR_MAPS) {
      const texture = display.textures[map]
      expect(Array.from(texture.image.data as Uint8Array)).toEqual([...DEFAULT_MAP_RGBA[map]])
      expect(texture.image.width).toBe(1)
      expect(texture.image.height).toBe(1)
      expect(texture.colorSpace).toBe(map === 'baseColor' ? SRGBColorSpace : NoColorSpace)
      expect(texture.flipY).toBe(true)
    }
    expect(display.textures.ao.channel).toBe(0)
    expect(display.material.map).toBe(display.textures.baseColor)
    expect(display.material.normalMap).toBe(display.textures.normal)
    expect(display.material.roughnessMap).toBe(display.textures.roughness)
    expect(display.material.metalnessMap).toBe(display.textures.metalness)
    expect(display.material.aoMap).toBe(display.textures.ao)

    const previousBaseColor = display.textures.baseColor
    const baseColorDispose = vi.spyOn(previousBaseColor, 'dispose')
    display.setMaps({
      baseColor: {
        width: 1,
        height: 1,
        pixels: new Uint8ClampedArray([200, 100, 50, 255]),
      },
      roughness: {
        width: 1,
        height: 1,
        pixels: new Uint8ClampedArray([64, 64, 64, 255]),
      },
    })
    expect(baseColorDispose).toHaveBeenCalledTimes(1)
    expect(display.material.map).toBe(display.textures.baseColor)
    expect(display.textures.baseColor.colorSpace).toBe(SRGBColorSpace)
    expect(Array.from(display.textures.baseColor.image.data as Uint8Array)).toEqual([
      200, 100, 50, 255,
    ])
    expect(display.material.roughnessMap).toBe(display.textures.roughness)
    expect(display.textures.roughness.colorSpace).toBe(NoColorSpace)
    expect(Array.from(display.textures.roughness.image.data as Uint8Array)).toEqual([
      64, 64, 64, 255,
    ])
    expect(Array.from(display.textures.normal.image.data as Uint8Array)).toEqual([
      128, 128, 255, 255,
    ])
    expect(display.textures.normal.colorSpace).toBe(NoColorSpace)
    display.dispose()
  })

  it('rotates only the sphere on orbit changes while camera, environment and maps stay fixed', async () => {
    const setup = createOptions()
    const display = await SpherePreviewRenderer.create(fakeCanvas(), setup.options)
    const cameraPosition = display.camera.position.clone()
    const cameraQuaternion = display.camera.quaternion.clone()
    const environment = display.scene.environment
    const textures = { ...display.textures }
    const setupMapSpies = vi.spyOn(display, 'setMaps')

    display.setOrbit({ yaw: 0.5, pitch: -0.2 })
    display.render()
    expect(display.mesh.rotation.y).toBeCloseTo(0.5)
    expect(display.mesh.rotation.x).toBeCloseTo(-0.2)
    expect(display.camera.position.equals(cameraPosition)).toBe(true)
    expect(display.camera.quaternion.equals(cameraQuaternion)).toBe(true)
    expect(display.scene.environment).toBe(environment)
    expect(setup.loadHdri).toHaveBeenCalledTimes(1)
    expect(setupMapSpies).not.toHaveBeenCalled()
    expect(display.textures).toEqual(textures)
    expect(setup.renderer.render).toHaveBeenCalledTimes(1)

    display.setOrbit({ yaw: -0.4, pitch: 10 })
    display.render()
    expect(display.mesh.rotation.y).toBeCloseTo(-0.4)
    expect(display.mesh.rotation.x).toBeCloseTo(Math.PI * 0.45)
    expect(display.camera.position.equals(cameraPosition)).toBe(true)
    expect(display.scene.environment).toBe(environment)
    expect(setup.loadHdri).toHaveBeenCalledTimes(1)
    expect(setup.renderer.render).toHaveBeenCalledTimes(2)
    display.dispose()
  })

  it('reports an actionable error and cleans up when the display renderer cannot initialize', async () => {
    const renderer = fakeDisplayRenderer()
    const setup = createOptions({ renderer })
    setup.options.rendererFactory = vi.fn(() => {
      throw new Error('unable to create WebGL context')
    })

    await expect(SpherePreviewRenderer.create(fakeCanvas(), setup.options)).rejects.toThrow(
      /PBR sphere display renderer could not initialize WebGL.*2D previews and export remain available/,
    )
    expect(setup.loadHdri).not.toHaveBeenCalled()
    expect(setup.pmremFactory).not.toHaveBeenCalled()
    expect(renderer.dispose).not.toHaveBeenCalled()
  })
})
