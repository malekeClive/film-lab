import { FilmLabError } from '../image/errors'
import {
  assertRenderable, CURVE_CHANNELS, GRADING_ZONES, isNeutralCurve, isNeutralGrading, isNeutralMixer, MIXER_BANDS, MIXER_KEYS,
  type Recipe,
} from '../recipes/recipe'
import { curveTangents, MAX_CURVE_POINTS } from './curve'
import { whiteBalanceGains, zoneTint } from './grade'
import { FULLSCREEN_VERTEX, GRADE_FRAGMENT, PRESENT_FRAGMENT } from './shaders'
import { fitWithin, resolveView, type Size, type View } from './viewport'

export interface Rect extends Size {
  x: number
  y: number
}

interface Target {
  texture: WebGLTexture
  framebuffer: WebGLFramebuffer
}

interface Program {
  handle: WebGLProgram
  uniform: (name: string) => WebGLUniformLocation | null
}

interface PreviewState extends Size {
  original: Target
  processed: Target
  /** Full-resolution size, which defines the framing coordinates. */
  imageSize: Size
}

/**
 * Owns one WebGL2 context. Every GPU object is created and freed here.
 * After a context loss, call `restore()` and set the preview again.
 */
export class Renderer {
  readonly gl: WebGL2RenderingContext
  readonly maxTextureSize: number
  private grade!: Program
  private present!: Program
  private preview: PreviewState | null = null

  constructor(readonly canvas: HTMLCanvasElement | OffscreenCanvas) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    }) as WebGL2RenderingContext | null
    if (!gl) {
      throw new FilmLabError('WebGL 2 is not available, so Film Lab cannot render. Turn on hardware acceleration or use a current version of Chrome.')
    }
    this.gl = gl
    this.maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number
    this.restore()
  }

  /** Builds programs. Also used after a context is restored. */
  restore(): void {
    this.preview = null
    this.grade = this.createProgram(GRADE_FRAGMENT)
    this.present = this.createProgram(PRESENT_FRAGMENT)
  }

  setPreview(bitmap: ImageBitmap, imageSize: Size): void {
    this.clearPreview()
    const { width, height } = bitmap
    const original = this.createTarget(width, height, true)
    let processed: Target
    try {
      processed = this.createTarget(width, height, true)
    } catch (error) {
      this.deleteTarget(original)
      throw error
    }
    this.upload(original.texture, bitmap, { x: 0, y: 0, width, height })
    this.gl.generateMipmap(this.gl.TEXTURE_2D)
    this.preview = { width, height, original, processed, imageSize }
    this.checkErrors('uploading the preview')
  }

  clearPreview(): void {
    if (!this.preview) return
    this.deleteTarget(this.preview.original)
    this.deleteTarget(this.preview.processed)
    this.preview = null
  }

  renderPreview(recipe: Recipe): void {
    const preview = this.requirePreview()
    const { gl } = this
    this.runGrade(preview.original.texture, preview.processed, preview, recipe)
    gl.bindTexture(gl.TEXTURE_2D, preview.processed.texture)
    gl.generateMipmap(gl.TEXTURE_2D)
  }

  /** Straight-alpha RGBA8, top row first. */
  readPreview(which: 'original' | 'processed' = 'processed'): Uint8ClampedArray<ArrayBuffer> {
    const preview = this.requirePreview()
    return this.readTarget(preview[which], preview)
  }

  /**
   * Reads real preview pixels on an even grid, at most `longEdge` per side.
   * Nothing is averaged, so clipped values stay clipped.
   */
  samplePreview(which: 'original' | 'processed', longEdge: number): Uint8ClampedArray<ArrayBuffer> {
    const preview = this.requirePreview()
    const { gl } = this
    const { width, height } = fitWithin(preview.width, preview.height, longEdge)
    const target = this.createTarget(width, height, false)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, preview[which].framebuffer)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, target.framebuffer)
    gl.blitFramebuffer(0, 0, preview.width, preview.height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST)
    const pixels = this.readTarget(target, { width, height })
    this.deleteTarget(target)
    return pixels
  }

  /** Draws to the canvas. `split` is a 0..1 fraction of the canvas width. */
  draw(view: View, split: number): void {
    const { gl, canvas } = this
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, canvas.width, canvas.height)
    if (!this.preview) {
      gl.clearColor(15 / 255, 15 / 255, 15 / 255, 1)
      gl.clear(gl.COLOR_BUFFER_BIT)
      return
    }
    const { original, processed, imageSize, width } = this.preview
    const { scale, center } = resolveView(view, canvas, imageSize)
    const previewScale = scale * (imageSize.width / width)

    gl.useProgram(this.present.handle)
    this.bindForDisplay(0, original.texture, previewScale)
    this.bindForDisplay(1, processed.texture, previewScale)
    gl.uniform1i(this.present.uniform('u_original'), 0)
    gl.uniform1i(this.present.uniform('u_processed'), 1)
    gl.uniform2f(this.present.uniform('u_canvas'), canvas.width, canvas.height)
    gl.uniform2f(this.present.uniform('u_imageSize'), imageSize.width, imageSize.height)
    gl.uniform2f(this.present.uniform('u_center'), center.x, center.y)
    gl.uniform1f(this.present.uniform('u_scale'), scale)
    gl.uniform1f(this.present.uniform('u_splitX'), split * canvas.width)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  /**
   * Renders a full-resolution bitmap in tiles with the preview's program.
   * The tile buffer is reused; consume it before returning from `onTile`.
   */
  async renderTiles(
    bitmap: ImageBitmap,
    recipe: Recipe,
    tileSize: number,
    onTile: (pixels: Uint8ClampedArray<ArrayBuffer>, rect: Rect, progress: number) => void | Promise<void>,
  ): Promise<void> {
    const size = Math.min(tileSize, this.maxTextureSize)
    const tileWidth = Math.min(size, bitmap.width)
    const tileHeight = Math.min(size, bitmap.height)
    const total = Math.ceil(bitmap.width / size) * Math.ceil(bitmap.height / size)
    const source = this.createTexture(tileWidth, tileHeight, false)
    let target: Target | null = null
    try {
      target = this.createTarget(tileWidth, tileHeight, false)
      let done = 0
      for (let y = 0; y < bitmap.height; y += size) {
        for (let x = 0; x < bitmap.width; x += size) {
          const rect = {
            x,
            y,
            width: Math.min(size, bitmap.width - x),
            height: Math.min(size, bitmap.height - y),
          }
          this.upload(source, bitmap, rect)
          this.runGrade(source, target, rect, recipe)
          const pixels = this.readTarget(target, rect)
          this.checkErrors('rendering the export')
          done += 1
          await onTile(pixels, rect, done / total)
        }
      }
    } finally {
      this.gl.deleteTexture(source)
      if (target) this.deleteTarget(target)
    }
  }

  dispose(): void {
    this.clearPreview()
    this.gl.deleteProgram(this.grade.handle)
    this.gl.deleteProgram(this.present.handle)
  }

  private runGrade(source: WebGLTexture, target: Target, size: Size, recipe: Recipe): void {
    assertRenderable(recipe)
    const { gl } = this
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer)
    gl.viewport(0, 0, size.width, size.height)
    gl.useProgram(this.grade.handle)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, source)
    gl.uniform1i(this.grade.uniform('u_source'), 0)
    const exposure = 2 ** recipe.exposureEV
    const [r, g, b] = whiteBalanceGains(recipe.temperature, recipe.tint)
    gl.uniform3f(this.grade.uniform('u_gains'), r * exposure, g * exposure, b * exposure)
    gl.uniform1f(this.grade.uniform('u_shadows'), recipe.shadows)
    gl.uniform1f(this.grade.uniform('u_highlights'), recipe.highlights)
    gl.uniform1f(this.grade.uniform('u_contrast'), recipe.contrast)
    gl.uniform1f(this.grade.uniform('u_saturation'), recipe.saturation)
    const curveData = new Float32Array(CURVE_CHANNELS.length * MAX_CURVE_POINTS * 3)
    const curveCounts = CURVE_CHANNELS.map((channel, c) => {
      const points = recipe.curves[channel]
      // The master always runs: skipping it changes the rounding of older recipes.
      if (channel !== 'master' && isNeutralCurve(points)) return 0
      const tangents = curveTangents(points)
      curveData.set(points.flatMap(([x, y], i) => [x, y, tangents[i]]), c * MAX_CURVE_POINTS * 3)
      return points.length
    })
    gl.uniform1iv(this.grade.uniform('u_curveCount'), curveCounts)
    gl.uniform3fv(this.grade.uniform('u_curve'), curveData)
    const { grading, mixer } = recipe
    gl.uniform1i(this.grade.uniform('u_mixerOn'), isNeutralMixer(mixer) ? 0 : 1)
    gl.uniform3fv(this.grade.uniform('u_mixer'), MIXER_BANDS.flatMap((band) => MIXER_KEYS.map((key) => mixer[band][key])))
    gl.uniform1i(this.grade.uniform('u_gradingOn'), isNeutralGrading(grading) ? 0 : 1)
    gl.uniform3fv(this.grade.uniform('u_zoneTint'), GRADING_ZONES.flatMap((zone) => zoneTint(grading[zone])))
    gl.uniform3fv(this.grade.uniform('u_zoneLuminance'), GRADING_ZONES.map((zone) => grading[zone].luminance))
    gl.uniform1f(this.grade.uniform('u_balance'), grading.balance)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  private readTarget(target: Target, size: Size): Uint8ClampedArray<ArrayBuffer> {
    const { gl } = this
    const pixels = new Uint8ClampedArray(size.width * size.height * 4)
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer)
    gl.readPixels(0, 0, size.width, size.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    return pixels
  }

  private upload(texture: WebGLTexture, bitmap: ImageBitmap, rect: Rect): void {
    const { gl } = this
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, rect.x)
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, rect.y)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, rect.width, rect.height, gl.RGBA, gl.UNSIGNED_BYTE, bitmap)
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0)
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0)
  }

  private bindForDisplay(unit: number, texture: WebGLTexture, scale: number): void {
    const { gl } = this
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    // Show real pixels when enlarged; filter when reduced.
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, scale >= 2 ? gl.NEAREST : gl.LINEAR)
  }

  private createTexture(width: number, height: number, mipmapped: boolean): WebGLTexture {
    const { gl } = this
    this.assertContext('allocating GPU memory')
    if (width > this.maxTextureSize || height > this.maxTextureSize) {
      throw new FilmLabError(`A ${width} × ${height} texture is larger than this GPU allows (${this.maxTextureSize} px).`)
    }
    const texture = gl.createTexture()
    if (!texture) throw new FilmLabError('The GPU could not allocate a texture.')
    const levels = mipmapped ? Math.floor(Math.log2(Math.max(width, height))) + 1 : 1
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texStorage2D(gl.TEXTURE_2D, levels, gl.RGBA8, width, height)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmapped ? gl.LINEAR_MIPMAP_LINEAR : gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return texture
  }

  private createTarget(width: number, height: number, mipmapped: boolean): Target {
    const { gl } = this
    const texture = this.createTexture(width, height, mipmapped)
    const framebuffer = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      gl.deleteFramebuffer(framebuffer)
      gl.deleteTexture(texture)
      throw new FilmLabError('The GPU could not create a render target.')
    }
    return { texture, framebuffer }
  }

  private deleteTarget(target: Target): void {
    this.gl.deleteFramebuffer(target.framebuffer)
    this.gl.deleteTexture(target.texture)
  }

  private createProgram(fragment: string): Program {
    const { gl } = this
    const handle = gl.createProgram()
    for (const [type, source] of [
      [gl.VERTEX_SHADER, FULLSCREEN_VERTEX],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type)
      if (!shader) throw new FilmLabError('The graphics context was lost.')
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      gl.attachShader(handle, shader)
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        throw new Error(`Shader failed to compile: ${gl.getShaderInfoLog(shader)}`)
      }
      gl.deleteShader(shader)
    }
    gl.linkProgram(handle)
    if (!gl.getProgramParameter(handle, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error(`Shader failed to link: ${gl.getProgramInfoLog(handle)}`)
    }
    const locations = new Map<string, WebGLUniformLocation | null>()
    return {
      handle,
      uniform: (name) => {
        if (!locations.has(name)) locations.set(name, gl.getUniformLocation(handle, name))
        return locations.get(name) ?? null
      },
    }
  }

  private requirePreview(): PreviewState {
    if (!this.preview) throw new Error('No preview image is loaded.')
    return this.preview
  }

  private assertContext(action: string): void {
    if (this.gl.isContextLost()) {
      throw new FilmLabError(`The graphics context was lost while ${action}. Try again once the preview returns.`)
    }
  }

  private checkErrors(action: string): void {
    const { gl } = this
    this.assertContext(action)
    const code = gl.getError()
    if (code === gl.OUT_OF_MEMORY) throw new FilmLabError(`The GPU ran out of memory while ${action}.`)
    if (code !== gl.NO_ERROR) throw new Error(`WebGL error 0x${code.toString(16)} while ${action}.`)
  }
}
