export async function decodeBC7(page, data, w, h) {
  const image = await page.evaluate(
    ({ src, w, h }) => {
      const gl = new OffscreenCanvas(w, h).getContext("webgl2");
      const ext = gl.getExtension("EXT_texture_compression_bptc");
      const prog = gl.createProgram();
      for (const [type, code] of [
        [
          gl.VERTEX_SHADER,
          "out vec2 uv;void main(){uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(uv*2.-1.,0,1);}",
        ],
        [
          gl.FRAGMENT_SHADER,
          "precision highp float;in vec2 uv;out vec4 frag;uniform sampler2D tex;void main(){frag=texture(tex,uv);}",
        ],
      ]) {
        const s = gl.createShader(type);
        gl.shaderSource(s, "#version 300 es\n" + code);
        gl.compileShader(s);
        gl.attachShader(prog, s);
      }
      gl.linkProgram(prog);
      gl.useProgram(prog);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.compressedTexImage2D(
        gl.TEXTURE_2D,
        0,
        ext.COMPRESSED_RGBA_BPTC_UNORM_EXT,
        w,
        h,
        0,
        Uint8Array.from(atob(src), (v) => v.charCodeAt(0)),
      );
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const a = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, a);
      if (gl.getError()) throw Error("Texture decode failed");
      let s = "";
      for (let i = 0; i < a.length; i += 32768)
        s += String.fromCharCode(...a.subarray(i, i + 32768));
      return btoa(s);
    },
    { src: data.toString("base64"), w, h },
  );
  return Buffer.from(image, "base64");
}
