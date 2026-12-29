import { MIXER_BANDS } from '../recipes/recipe'
import { MAX_CURVE_POINTS } from './curve'
import { BAND_HUES, LIFT_STRENGTH, MAX_HUE_SHIFT } from './grade'

const BANDS = MIXER_BANDS.length
const bandHues = [...MIXER_BANDS.map((band) => BAND_HUES[band]), 360].map((hue) => hue.toFixed(1)).join(', ')

/** Full-screen triangle; needs no vertex buffer. */
export const FULLSCREEN_VERTEX = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`

/** IEC 61966-2-1 transfer functions. Must match color.ts. */
export const TRANSFER_GLSL = `
vec3 srgbToLinear(vec3 v) {
  return mix(pow((v + 0.055) / 1.055, vec3(2.4)), v / 12.92, lessThanEqual(v, vec3(0.04045)));
}

vec3 linearToSrgb(vec3 v) {
  return mix(1.055 * pow(v, vec3(1.0 / 2.4)) - 0.055, v * 12.92, lessThanEqual(v, vec3(0.0031308)));
}
`

/**
 * The look pipeline. Preview and export both run this exact program.
 * One texel in, one pixel out: no filtering, so it is tile-safe.
 * Texture row 0 is the top of the image, and stays row 0 in the target.
 */
export const GRADE_FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2D;

uniform sampler2D u_source; // sRGB-encoded, straight alpha
uniform vec3 u_gains;       // exposure * white balance, linear
uniform float u_shadows;
uniform float u_highlights;
uniform float u_contrast;
uniform float u_saturation;
// Master, red, green, blue. A count of 0 skips that curve.
uniform int u_curveCount[4];
uniform vec3 u_curve[4 * ${MAX_CURVE_POINTS}]; // x, y, tangent
uniform bool u_mixerOn;
uniform vec3 u_mixer[${BANDS}];  // hue, saturation, luminance
uniform bool u_gradingOn;
uniform vec3 u_zoneTint[3];      // shadows, midtones, highlights
uniform vec3 u_zoneLuminance;
uniform float u_balance;
out vec4 outColor;

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
const float BAND_HUES[${BANDS + 1}] = float[](${bandHues});

${TRANSFER_GLSL}
vec3 applyShadows(vec3 c) {
  float room = 1.0 - min(1.0, dot(c, LUMA));
  return c * (1.0 + u_shadows * (u_shadows > 0.0 ? 2.0 : 0.9) * room * room * room);
}

vec3 applyHighlights(vec3 c) {
  float y = dot(c, LUMA);
  if (y <= 0.5) return c;
  float t = y - 0.5;
  float moved = u_highlights < 0.0 ? t / (1.0 - u_highlights * t) : t * (1.0 + u_highlights * t);
  return c * ((0.5 + moved) / y);
}

vec3 applyContrast(vec3 c) {
  if (u_contrast <= 0.0) return 0.5 + (c - 0.5) * (1.0 + 0.5 * u_contrast);
  vec3 power = vec3(exp2(u_contrast));
  vec3 low = 0.5 * pow(2.0 * c, power);
  vec3 high = 1.0 - 0.5 * pow(max(2.0 * (1.0 - c), 0.0), power);
  return mix(high, low, lessThan(c, vec3(0.5)));
}

vec3 hueToRgb(float hue) {
  return clamp(abs(mod(hue / 60.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
}

vec3 fitGamut(float y, vec3 chroma) {
  float high = max(chroma.r, max(chroma.g, chroma.b));
  float low = min(chroma.r, min(chroma.g, chroma.b));
  float fit = 1.0;
  if (high > 1.0 - y) fit = min(fit, (1.0 - y) / high);
  if (low < -y) fit = min(fit, y / -low);
  return clamp(y + chroma * fit, 0.0, 1.0);
}

vec3 applyMixer(vec3 c) {
  float high = max(c.r, max(c.g, c.b));
  float low = min(c.r, min(c.g, c.b));
  float chroma = high - low;
  if (chroma <= 0.0) return c;
  float hue = high == c.r ? 60.0 * mod((c.g - c.b) / chroma, 6.0)
            : high == c.g ? 60.0 * ((c.b - c.r) / chroma + 2.0)
                          : 60.0 * ((c.r - c.g) / chroma + 4.0);
  int i = ${BANDS - 1};
  while (i > 0 && hue < BAND_HUES[i]) i--;
  float t = smoothstep(BAND_HUES[i], BAND_HUES[i + 1], hue);
  vec3 band = mix(u_mixer[i], u_mixer[(i + 1) % ${BANDS}], t);

  vec3 turned = low + chroma * hueToRgb(hue + ${MAX_HUE_SHIFT.toFixed(1)} * band.x);
  float y = dot(turned, LUMA);
  float faint = 1.0 - chroma;
  float weight = 1.0 - faint * faint * faint;
  float moved = pow(y, exp2(-band.z * weight));
  return fitGamut(moved, (turned - y) * (1.0 + band.y) * (moved / y));
}

vec3 zoneWeights(float y) {
  return vec3((1.0 - y) * (1.0 - y), 2.0 * y * (1.0 - y), y * y);
}

vec3 applyGrading(vec3 c) {
  float y = dot(c, LUMA);
  float moved = clamp(y + ${LIFT_STRENGTH} * dot(zoneWeights(y), u_zoneLuminance), 0.0, 1.0);
  vec3 w = zoneWeights(y > 0.0 ? pow(y, exp2(-u_balance)) : 0.0);
  return fitGamut(moved, c - y + w.x * u_zoneTint[0] + w.y * u_zoneTint[1] + w.z * u_zoneTint[2]);
}

float evaluateCurve(int channel, float x) {
  int count = u_curveCount[channel];
  if (count == 0) return x;
  int first = channel * ${MAX_CURVE_POINTS};
  if (x <= u_curve[first].x) return u_curve[first].y;
  for (int i = first + 1; i < first + count; i++) {
    if (x > u_curve[i].x) continue;
    vec3 a = u_curve[i - 1];
    vec3 b = u_curve[i];
    float h = b.x - a.x;
    float t = (x - a.x) / h;
    float t2 = t * t;
    float t3 = t2 * t;
    return (2.0 * t3 - 3.0 * t2 + 1.0) * a.y + (t3 - 2.0 * t2 + t) * h * a.z
         + (3.0 * t2 - 2.0 * t3) * b.y + (t3 - t2) * h * b.z;
  }
  return u_curve[first + count - 1].y;
}

// Order and formulas: ENGINE_SPEC.md. CPU reference: grade.ts.
void main() {
  vec4 source = texelFetch(u_source, ivec2(gl_FragCoord.xy), 0);
  // Not clamped yet: highlights can still recover values above 1.
  vec3 c = linearToSrgb(srgbToLinear(source.rgb) * u_gains);
  c = applyHighlights(applyShadows(c));
  c = clamp(c, 0.0, 1.0);
  if (u_mixerOn) c = applyMixer(c);
  c = applyContrast(c);
  c = vec3(evaluateCurve(0, c.r), evaluateCurve(0, c.g), evaluateCurve(0, c.b));
  c = vec3(evaluateCurve(1, c.r), evaluateCurve(2, c.g), evaluateCurve(3, c.b));
  c = mix(vec3(dot(c, LUMA)), c, 1.0 + u_saturation);
  c = clamp(c, 0.0, 1.0);
  if (u_gradingOn) c = applyGrading(c);
  outColor = vec4(c, source.a);
}`

/** Draws original and processed with one shared framing, split at a canvas column. */
export const PRESENT_FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2D;

uniform sampler2D u_original;
uniform sampler2D u_processed;
uniform vec2 u_canvas;     // device px
uniform vec2 u_imageSize;  // full-resolution source px
uniform vec2 u_center;     // source px shown at the canvas center
uniform float u_scale;     // device px per source px
uniform float u_splitX;    // device px; left of it is the original
out vec4 outColor;

const vec3 SURROUND = vec3(15.0 / 255.0);
const vec3 MATTE = vec3(0.5);

void main() {
  vec2 screen = vec2(gl_FragCoord.x, u_canvas.y - gl_FragCoord.y);
  vec2 uv = ((screen - 0.5 * u_canvas) / u_scale + u_center) / u_imageSize;
  // Sample before branching so mip selection has valid derivatives.
  vec4 original = texture(u_original, uv);
  vec4 processed = texture(u_processed, uv);
  bool outside = any(lessThan(uv, vec2(0.0))) || any(greaterThanEqual(uv, vec2(1.0)));
  vec4 color = screen.x < u_splitX ? original : processed;
  outColor = vec4(outside ? SURROUND : mix(MATTE, color.rgb, color.a), 1.0);
}`
