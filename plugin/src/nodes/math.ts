import type { NodeRegistration } from '../framework/nodeContract'
import { stringParam } from '../framework/nodeUtils'
import { registerNode } from '../framework/nodeRegistry'

const MATH_OPERATIONS: Record<string, number> = {
  add: 0,
  subtract: 1,
  multiply: 2,
  min: 3,
  max: 4,
}

const registration: NodeRegistration = {
  definition: {
    type: 'math',
    label: 'Math',
    category: 'math',
    description: 'Combines two grayscale inputs with a math operation.',
    inputs: [
      { id: 'a', label: 'A', kind: 'gray' },
      { id: 'b', label: 'B', kind: 'gray', optional: true },
    ],
    outputs: [{ id: 'out', label: 'Output', kind: 'gray' }],
    params: [
      {
        key: 'operation',
        label: 'Operation',
        type: 'select',
        defaultValue: 'multiply',
        options: [
          { value: 'add', label: 'Add' },
          { value: 'subtract', label: 'Subtract' },
          { value: 'multiply', label: 'Multiply' },
          { value: 'min', label: 'Minimum' },
          { value: 'max', label: 'Maximum' },
        ],
      },
    ],
  },
  shader: ({ params }) => {
    const uniforms = new Float32Array(16)
    uniforms[0] = MATH_OPERATIONS[stringParam(params, 'operation', 'multiply')] ?? 2
    return {
      uniforms,
      fragmentBody: `
@fragment
fn fs(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
  let a = textureSampleLevel(tex0, samp, uv, 0.0).r;
  let b = textureSampleLevel(tex1, samp, uv, 0.0).r;
  let op = i32(params.p0.x);
  var v = 0.0;
  if (op == 0) {
    v = a + b;
  } else if (op == 1) {
    v = a - b;
  } else if (op == 2) {
    v = a * b;
  } else if (op == 3) {
    v = min(a, b);
  } else {
    v = max(a, b);
  }
  v = clamp(v, 0.0, 1.0);
  return vec4<f32>(v, v, v, 1.0);
}`,
    }
  },
}

registerNode(registration)
