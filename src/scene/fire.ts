import { eyeOf, type Frame, LENS, project } from "./camera.ts";
import lights from "./fire-lights.json" with { type: "json" };

const VERTEX = `#version 300 es
layout(location=0) in vec4 centre;
layout(location=1) in vec2 lamp;
flat out vec2 flame;
void main(){
 gl_Position=vec4(centre.xyz,1.);
 gl_PointSize=centre.w;
 flame=lamp;
}`;

const FRAGMENT = `#version 300 es
precision highp float;
flat in vec2 flame;
out vec4 frag;
void main(){
 vec2 p=gl_PointCoord*2.-1.;
 float d=dot(p,p);
 float halo=max(0.,exp2(-6.*d)-.015625);
 float tip=max(0.,-p.y);
 p.x=(p.x+tip*flame.y)*(.95+tip*4.);
 p.y*=p.y<0.?.45:.91;
 float core=exp2(-145.*dot(p,p));
 vec3 colour=vec3(.23,.075,.014)*halo+vec3(.89,.55,.18)*core;
 frag=vec4(colour*flame.x,0.);
}`;

// Full glow diameters in metres for torches, braziers and the two sizes of pyre.
const DIAMETERS = [1.7, 2.8, 4.6, 8];

export function createFires(gl: WebGL2RenderingContext, region: string): (frame: Frame) => void {
  const rows = (lights as Record<string, number[]>)[region];
  if (!rows?.length) return () => {};
  const program = gl.createProgram();
  const vao = gl.createVertexArray();
  const buffer = gl.createBuffer();
  if (!program || !vao || !buffer) throw new Error("the WebGL context is lost");
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) throw new Error("the WebGL context is lost");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  const data = new Float32Array((rows.length / 5) * 6);
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 24, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 24, 16);
  gl.bindVertexArray(null);

  let ceiling = -Infinity;
  for (let i = 0; i < rows.length; i += 5)
    ceiling = Math.max(ceiling, rows[i + 2]! / 100 + rows[i + 4]!);
  let checked = false;
  return (frame) => {
    const [ex, ey, ez] = eyeOf(frame);
    if (ez >= ceiling) return;
    const { width, height } = frame;
    const near = Math.max(0.5, frame.distance * 0.004);
    let n = 0;
    for (let i = 0; i < rows.length; i += 5) {
      const x = rows[i]! / 100,
        y = rows[i + 1]! / 100,
        z = rows[i + 2]! / 100;
      const hide = rows[i + 4]!;
      const d2 = (x - ex) ** 2 + (y - ey) ** 2 + (z - ez) ** 2;
      if (d2 >= hide * hide) continue;
      const p = project(frame, x, y, z);
      if (!p || p.x < 0 || p.y < 0 || p.x > width || p.y > height) continue;
      const t = Math.min(1, (1 - Math.sqrt(d2) / hide) * 3);
      data[n++] = (2 * p.x) / width - 1;
      data[n++] = 1 - (2 * p.y) / height;
      data[n++] = 1.000025 - (2 * near) / p.depth;
      data[n++] = (DIAMETERS[rows[i + 3]!]! * gl.canvas.height * LENS) / (2 * p.depth);
      data[n++] = t * t * (3 - 2 * t);
      data[n++] = Math.sin(x + y) * 0.25;
    }
    if (!n) return;
    if (!checked) {
      if (!gl.getProgramParameter(program, gl.LINK_STATUS))
        throw new Error(gl.getProgramInfoLog(program) ?? "fire shader");
      checked = true;
    }
    gl.useProgram(program);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, n);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.drawArrays(gl.POINTS, 0, n / 6);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
  };
}
