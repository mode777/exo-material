// Presentation-only display layer for the PBR sphere preview.
// WebGPU still owns node shader evaluation, PBR map generation, 2D previews,
// and export with no fallback. This module only renders the final sphere using
// three.js metallic-roughness shading with a fixed camera and fixed bundled HDRI.
import {
  ACESFilmicToneMapping,
  ClampToEdgeWrapping,
  Color,
  DataTexture,
  EquirectangularReflectionMapping,
  HalfFloatType,
  LinearFilter,
  LinearSRGBColorSpace,
  Mesh,
  MeshStandardMaterial,
  NoColorSpace,
  PerspectiveCamera,
  PMREMGenerator,
  RGBAFormat,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  UnsignedByteType,
  WebGLRenderer,
  type Texture,
} from 'three'
import { getDefaultRgbaForChannel } from '../framework/outputNode'
import type { PbrChannel } from '../graph/types'
import { decodeRadianceHdr, encodeHalfRgba, loadBundledHdri } from '../webgpu/hdri'
import { clampOrbitPitch, type SphereOrbit } from '../webgpu/pbrOrbit'
import type { SphereMapImages, SphereMapPixels } from './types'

export const SPHERE_DISPLAY_SIZE = 256

const SPHERE_TEXTURE_CHANNELS: readonly PbrChannel[] = [
  'baseColor',
  'normal',
  'roughness',
  'metalness',
  'ao',
  'height',
]

export interface SphereDisplayRenderer {
  outputColorSpace: string
  toneMapping: number
  toneMappingExposure: number
  setPixelRatio(value: number): void
  setSize(width: number, height: number, updateStyle?: boolean): void
  render(scene: Scene, camera: PerspectiveCamera): void
  dispose(): void
}

export interface SphereEnvironmentTarget {
  texture: Texture
  dispose(): void
}

export interface SpherePmremGenerator {
  fromEquirectangular(texture: Texture): SphereEnvironmentTarget
  dispose(): void
}

export type SphereRendererFactory = (canvas: HTMLCanvasElement) => SphereDisplayRenderer
export type SpherePmremFactory = (renderer: SphereDisplayRenderer) => SpherePmremGenerator

export interface SpherePreviewRendererOptions {
  /** Injectable for tests; defaults to a three.js WebGLRenderer. */
  rendererFactory?: SphereRendererFactory
  /** Injectable for tests; defaults to three.js PMREMGenerator. */
  pmremFactory?: SpherePmremFactory
  /** Injectable for tests; defaults to loading the bundled local HDRI asset. */
  loadHdri?: () => Promise<Uint8Array>
}

const MAP_COLOR_SPACES: Record<PbrChannel, string> = {
  baseColor: SRGBColorSpace,
  normal: NoColorSpace,
  roughness: NoColorSpace,
  metalness: NoColorSpace,
  ao: NoColorSpace,
  height: NoColorSpace,
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function defaultRendererFactory(canvas: HTMLCanvasElement): SphereDisplayRenderer {
  return new WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  }) as unknown as SphereDisplayRenderer
}

function defaultPmremFactory(renderer: SphereDisplayRenderer): SpherePmremGenerator {
  return new PMREMGenerator(renderer as unknown as WebGLRenderer)
}

function createMapTexture(map: PbrChannel, image: SphereMapPixels | null): DataTexture {
  const width = image ? image.width : 1
  const height = image ? image.height : 1
  const data = image
    ? new Uint8Array(image.pixels)
    : new Uint8Array(getDefaultRgbaForChannel(map))
  const texture = new DataTexture(data, width, height, RGBAFormat, UnsignedByteType)
  texture.colorSpace = MAP_COLOR_SPACES[map]
  texture.flipY = true
  texture.magFilter = LinearFilter
  texture.minFilter = LinearFilter
  texture.wrapS = ClampToEdgeWrapping
  texture.wrapT = ClampToEdgeWrapping
  texture.generateMipmaps = false
  if (map === 'ao') texture.channel = 0
  texture.needsUpdate = true
  return texture
}

function createDefaultTextures(): Record<string, DataTexture> {
  const textures: Record<string, DataTexture> = {}
  for (const map of SPHERE_TEXTURE_CHANNELS) textures[map] = createMapTexture(map, null)
  return textures
}

function createSphereMaterial(textures: Record<string, DataTexture>): MeshStandardMaterial {
  const material = new MeshStandardMaterial({
    map: textures.baseColor,
    normalMap: textures.normal,
    roughnessMap: textures.roughness,
    metalnessMap: textures.metalness,
    aoMap: textures.ao,
    roughness: 1,
    metalness: 1,
    aoMapIntensity: 1,
  })
  // PBR maps use OpenGL tangent-space normals (+Y).
  material.normalScale.set(1, 1)
  return material
}

async function buildEnvironment(
  renderer: SphereDisplayRenderer,
  pmremFactory: SpherePmremFactory,
  loadHdri: () => Promise<Uint8Array>,
): Promise<{ hdrTexture: DataTexture; target: SphereEnvironmentTarget }> {
  let bytes: Uint8Array
  try {
    bytes = await loadHdri()
  } catch (error) {
    throw new Error(
      `Bundled HDRI lighting asset is unavailable: ${messageOf(error)} Exo Material requires its bundled environment map and does not fetch a remote environment map at runtime.`,
      { cause: error },
    )
  }
  const decoded = decodeRadianceHdr(bytes)
  if (!decoded.ok) {
    throw new Error(
      `${decoded.error} Exo Material requires its bundled environment map and does not fetch a remote environment map at runtime.`,
    )
  }
  const hdrTexture = new DataTexture(
    encodeHalfRgba(decoded.pixels),
    decoded.width,
    decoded.height,
    RGBAFormat,
    HalfFloatType,
  )
  hdrTexture.mapping = EquirectangularReflectionMapping
  hdrTexture.flipY = true
  hdrTexture.colorSpace = LinearSRGBColorSpace
  hdrTexture.needsUpdate = true

  const pmrem = pmremFactory(renderer)
  try {
    const target = pmrem.fromEquirectangular(hdrTexture)
    return { hdrTexture, target }
  } catch (error) {
    hdrTexture.dispose()
    throw new Error(
      `Bundled HDRI could not be converted to a prefiltered environment map: ${messageOf(error)}.`,
      { cause: error },
    )
  } finally {
    pmrem.dispose()
  }
}

export class SpherePreviewRenderer {
  private readonly hdrTexture: DataTexture
  private readonly environmentTarget: SphereEnvironmentTarget
  private disposed = false

  private constructor(
    private readonly renderer: SphereDisplayRenderer,
    readonly scene: Scene,
    readonly camera: PerspectiveCamera,
    readonly mesh: Mesh,
    readonly geometry: SphereGeometry,
    readonly material: MeshStandardMaterial,
    readonly textures: Record<string, DataTexture>,
    hdrTexture: DataTexture,
    environmentTarget: SphereEnvironmentTarget,
  ) {
    this.hdrTexture = hdrTexture
    this.environmentTarget = environmentTarget
  }

  static async create(
    canvas: HTMLCanvasElement,
    options: SpherePreviewRendererOptions = {},
  ): Promise<SpherePreviewRenderer> {
    const rendererFactory = options.rendererFactory ?? defaultRendererFactory
    let renderer: SphereDisplayRenderer
    try {
      renderer = rendererFactory(canvas)
    } catch (error) {
      throw new Error(
        `PBR sphere display renderer could not initialize WebGL: ${messageOf(error)} 2D previews and export remain available on WebGPU.`,
        { cause: error },
      )
    }

    let geometry: SphereGeometry | null = null
    let material: MeshStandardMaterial | null = null
    let textures: Record<string, DataTexture> | null = null
    let hdrTexture: DataTexture | null = null
    let environmentTarget: SphereEnvironmentTarget | null = null
    try {
      const width = canvas.width > 0 ? canvas.width : SPHERE_DISPLAY_SIZE
      const height = canvas.height > 0 ? canvas.height : SPHERE_DISPLAY_SIZE
      renderer.outputColorSpace = SRGBColorSpace
      renderer.toneMapping = ACESFilmicToneMapping
      renderer.toneMappingExposure = 1
      renderer.setPixelRatio(1)
      renderer.setSize(width, height, false)

      const scene = new Scene()
      scene.background = new Color(0x0b0d12)
      const camera = new PerspectiveCamera(45, width / height, 0.1, 100)
      camera.position.set(0, 0, 3.2)
      camera.lookAt(0, 0, 0)

      geometry = new SphereGeometry(1, 64, 32)
      textures = createDefaultTextures()
      material = createSphereMaterial(textures)
      const mesh = new Mesh(geometry, material)
      mesh.rotation.order = 'YXZ'
      scene.add(mesh)

      const environment = await buildEnvironment(
        renderer,
        options.pmremFactory ?? defaultPmremFactory,
        options.loadHdri ?? (() => loadBundledHdri()),
      )
      hdrTexture = environment.hdrTexture
      environmentTarget = environment.target
      scene.environment = environmentTarget.texture

      return new SpherePreviewRenderer(
        renderer,
        scene,
        camera,
        mesh,
        geometry,
        material,
        textures,
        hdrTexture,
        environmentTarget,
      )
    } catch (error) {
      for (const texture of textures ? Object.values(textures) : []) texture.dispose()
      material?.dispose()
      geometry?.dispose()
      environmentTarget?.dispose()
      hdrTexture?.dispose()
      try {
        renderer.dispose()
      } catch {
        // Ignore cleanup errors during failed initialization.
      }
      if (error instanceof Error && error.message.startsWith('Bundled HDRI')) throw error
      throw new Error(
        `PBR sphere display renderer failed to initialize: ${messageOf(error)}. 2D previews and export remain available on WebGPU.`,
        { cause: error },
      )
    }
  }

  setMaps(maps: SphereMapImages): void {
    if (this.disposed) return
    for (const map of SPHERE_TEXTURE_CHANNELS) {
      const previous = this.textures[map]
      const next = createMapTexture(map, maps[map] ?? null)
      this.textures[map] = next
      previous.dispose()
    }
    this.material.map = this.textures.baseColor
    this.material.normalMap = this.textures.normal
    this.material.roughnessMap = this.textures.roughness
    this.material.metalnessMap = this.textures.metalness
    this.material.aoMap = this.textures.ao
    this.material.normalScale.set(1, 1)
    this.material.needsUpdate = true
  }

  setOrbit(orbit: SphereOrbit): void {
    if (this.disposed) return
    const yaw = Number.isFinite(orbit.yaw) ? orbit.yaw : 0
    this.mesh.rotation.set(clampOrbitPitch(orbit.pitch), yaw, 0)
  }

  render(): void {
    if (this.disposed) return
    this.renderer.render(this.scene, this.camera)
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    for (const texture of Object.values(this.textures)) texture.dispose()
    this.material.dispose()
    this.geometry.dispose()
    this.environmentTarget.dispose()
    this.hdrTexture.dispose()
    this.renderer.dispose()
  }
}
