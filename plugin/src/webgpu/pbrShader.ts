export function generateSphereShader(): string {
  return `struct SphereUniforms {
  yaw: f32,
  pitch: f32,
  _pad0: f32,
  _pad1: f32,
};

struct VertexOutput {
  @builtin(position) position: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@group(0) @binding(0) var samp: sampler;
@group(0) @binding(1) var baseColorTex: texture_2d<f32>;
@group(0) @binding(2) var normalTex: texture_2d<f32>;
@group(0) @binding(3) var roughnessTex: texture_2d<f32>;
@group(0) @binding(4) var metalnessTex: texture_2d<f32>;
@group(0) @binding(5) var aoTex: texture_2d<f32>;
@group(0) @binding(6) var envTex: texture_2d<f32>;
@group(0) @binding(7) var<uniform> sphereUniforms: SphereUniforms;

fn rotateY(v: vec3<f32>, angle: f32) -> vec3<f32> {
  let c = cos(angle);
  let s = sin(angle);
  return vec3<f32>(v.x * c + v.z * s, v.y, -v.x * s + v.z * c);
}

fn rotateX(v: vec3<f32>, angle: f32) -> vec3<f32> {
  let c = cos(angle);
  let s = sin(angle);
  return vec3<f32>(v.x, v.y * c - v.z * s, v.y * s + v.z * c);
}

fn environmentUv(direction: vec3<f32>) -> vec2<f32> {
  let dir = normalize(direction);
  let u = atan2(dir.z, dir.x) / 6.28318530718 + 0.5;
  let v = acos(clamp(dir.y, -1.0, 1.0)) / 3.14159265359;
  return vec2<f32>(u, v);
}

@vertex
fn vs(@builtin(vertex_index) index: u32) -> VertexOutput {
  var positions = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>(3.0, -1.0),
    vec2<f32>(-1.0, 3.0)
  );
  let p = positions[index];
  var out: VertexOutput;
  out.position = vec4<f32>(p, 0.0, 1.0);
  out.uv = vec2<f32>(p.x * 0.5 + 0.5, 1.0 - (p.y * 0.5 + 0.5));
  return out;
}

@fragment
fn fs(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
  let p = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
  let radius = 0.9;
  let r2 = dot(p, p);
  let background = vec3<f32>(0.06, 0.065, 0.075);
  if (r2 >= radius * radius) {
    return vec4<f32>(background, 1.0);
  }
  let z = sqrt(max(radius * radius - r2, 0.0));
  let nObj = normalize(vec3<f32>(p.x, p.y, z));
  let orbited = rotateX(rotateY(nObj, sphereUniforms.yaw), sphereUniforms.pitch);
  let theta = atan2(orbited.x, orbited.z);
  let phi = acos(clamp(orbited.y, -1.0, 1.0));
  let mapUv = vec2<f32>(theta / 6.28318530718 + 0.5, phi / 3.14159265359);
  let base = textureSampleLevel(baseColorTex, samp, mapUv, 0.0).rgb;
  let normalSample = textureSampleLevel(normalTex, samp, mapUv, 0.0).xyz * 2.0 - vec3<f32>(1.0);
  let roughness = clamp(textureSampleLevel(roughnessTex, samp, mapUv, 0.0).r, 0.04, 1.0);
  let metalness = clamp(textureSampleLevel(metalnessTex, samp, mapUv, 0.0).r, 0.0, 1.0);
  let ao = clamp(textureSampleLevel(aoTex, samp, mapUv, 0.0).r, 0.0, 1.0);
  let up = select(vec3<f32>(0.0, 1.0, 0.0), vec3<f32>(1.0, 0.0, 0.0), abs(orbited.y) > 0.99);
  let tangent = normalize(cross(up, orbited));
  let bitangent = cross(orbited, tangent);
  let n = normalize(
    tangent * normalSample.x + bitangent * normalSample.y + orbited * normalSample.z
  );
  let lightDir = normalize(vec3<f32>(0.6, 0.8, 0.7));
  let viewDir = vec3<f32>(0.0, 0.0, 1.0);
  let ndl = max(dot(n, lightDir), 0.0);
  let ndv = max(dot(n, viewDir), 0.001);
  let halfVec = normalize(lightDir + viewDir);
  let ndh = max(dot(n, halfVec), 0.0);
  let diffuseColor = base * (1.0 - metalness);
  let specColor = mix(vec3<f32>(0.04, 0.04, 0.04), base, metalness);
  let a = roughness * roughness;
  let a2 = a * a;
  let denom = ndh * ndh * (a2 - 1.0) + 1.0;
  let distribution = a2 / max(3.14159265359 * denom * denom, 0.0001);
  let k = (roughness + 1.0) * (roughness + 1.0) / 8.0;
  let geometry =
    (ndl / max(ndl * (1.0 - k) + k, 0.0001)) *
    (ndv / max(ndv * (1.0 - k) + k, 0.0001));
  let fresnel =
    specColor +
    (vec3<f32>(1.0) - specColor) * pow(1.0 - max(dot(halfVec, viewDir), 0.0), 5.0);
  let specular = (distribution * geometry * fresnel) / max(4.0 * ndl * ndv, 0.0001);
  let direct = (diffuseColor / 3.14159265359 + specular) * ndl * 3.14159265359;
  let envDiffuse = textureSampleLevel(envTex, samp, environmentUv(n), 0.0).rgb;
  let reflectionDir = reflect(-viewDir, n);
  let envSpecular = textureSampleLevel(
    envTex,
    samp,
    environmentUv(reflectionDir),
    0.0,
  ).rgb;
  let envFresnel =
    specColor +
    (vec3<f32>(1.0) - specColor) * pow(1.0 - clamp(dot(n, viewDir), 0.0, 1.0), 5.0);
  let ambientDiffuse = base * (1.0 - metalness) * envDiffuse * ao;
  let ambientSpecular = envSpecular * envFresnel * mix(1.0, 0.18, roughness) * ao;
  let ambient = ambientDiffuse + ambientSpecular;
  let color = ambient + direct * 0.35;
  let mapped = color / (color + vec3<f32>(1.0));
  return vec4<f32>(pow(mapped, vec3<f32>(1.0 / 2.2)), 1.0);
}
`
}
