import { describe, expect, it } from 'vitest'
import { generateSphereShader } from './pbrShader'

describe('PBR sphere shader', () => {
  it('declares vertex/fragment entry points, sampler and five map bindings', () => {
    const shader = generateSphereShader()
    expect(shader).toContain('@group(0) @binding(0) var samp: sampler;')
    for (const [index, name] of [
      [1, 'baseColorTex'],
      [2, 'normalTex'],
      [3, 'roughnessTex'],
      [4, 'metalnessTex'],
      [5, 'aoTex'],
    ] as const) {
      expect(shader).toContain(`@group(0) @binding(${index}) var ${name}: texture_2d<f32>;`)
    }
    expect(shader).toContain('@vertex')
    expect(shader).toContain('fn vs(')
    expect(shader).toContain('@fragment')
    expect(shader).toContain('fn fs(')
  })

  it('contains sphere mapping, tangent-space normal and PBR lighting code', () => {
    const shader = generateSphereShader()
    expect(shader).toContain('atan2(nObj.x, nObj.z)')
    expect(shader).toContain('acos(clamp(nObj.y')
    expect(shader).toContain('cross(up, nObj)')
    expect(shader).toContain('textureSampleLevel(baseColorTex')
    expect(shader).toContain('textureSampleLevel(normalTex')
    expect(shader).toContain('textureSampleLevel(roughnessTex')
    expect(shader).toContain('textureSampleLevel(metalnessTex')
    expect(shader).toContain('textureSampleLevel(aoTex')
    expect(shader).toContain('distribution')
    expect(shader).toContain('specular')
    expect(shader).toContain('ambient')
    expect(shader).toContain('pow(mapped, vec3<f32>(1.0 / 2.2))')
  })
})
