/**
 * Fitted fabric uses the islander's rest coordinates. Animation moves the
 * skin and the pattern together, including at the hip and shoulder seams.
 * The outer layers (shorts, shirts, cuffs and jackets) keep their volume.
 */
import { Color, Vector3 } from 'three'
import { skinMaterial } from './islanderBody'

// Distances inside the cut are positive. All measurements are millimetres
// from the pelvis, in the same frame as the two body templates.
const fabric = /* glsl */ `
  varying vec4 vTailor;
  uniform vec3 uCut;
  uniform vec3 uTop;
  uniform vec3 uBottom;
  uniform sampler2D uPrint;
  uniform bool uPrinted;
  uniform vec3 uTrim;
  float clothCoverage;

  float band(float y, float centre, float width) {
    return width - abs(y - centre);
  }

  vec3 wearing(vec3 skinColour) {
    float x = abs(vTailor.x);
    float y = vTailor.y;
    float z = vTailor.z;
    bool arm = vTailor.w > 0.3;
    bool woman = uCut.x > 0.5;
    bool front = z > 0.0;
    float top = uCut.y;
    float hem = uCut.z;
    float chest = woman ? 358.0 : 413.0;
    float centre = woman ? 81.0 : 85.0;
    float upper = -1000.0;
    float lower = -1000.0;

    // Leg openings curve up toward each hip. The band runs around the
    // whole waist, even when the centre panel narrows to a V in front.
    float high = woman ? 46.0 : 59.0;
    float leg = -126.0 + x * mix(0.85, woman ? 1.38 : 1.08, smoothstep(-30.0, 40.0, z));
    float brief = max(y - leg, y - high + (woman ? 13.0 : 25.0));
    if (hem == 1.0) {
      lower = min(brief, high - y - (woman ? 19.0 : 0.0) * (1.0 - smoothstep(0.0, 115.0, x)));
    } else if (hem > 1.0) {
      lower = min(88.0 - y, y + hem);
    }

    // Triangle top with a continuous underband and straps over the shoulders.
    if (top == 1.0) {
      float base = chest - (woman ? 68.0 : 54.0);
      float centreLine = mix(centre, 64.0, smoothstep(chest, 543.0, y));
      float strap = band(x, centreLine, 7.0);
      float cup = min(y - base, 102.0 - (y - base) * 0.46 - abs(x - centreLine));
      upper = max(band(y, base + 3.0, 8.0), min(strap, y - base));
      if (front) upper = max(upper, min(cup, 510.0 - y));
    } else if (top == 2.0 || top == 3.0) {
      float neckline = mix(348.0, 447.0 + 0.001 * x * x, smoothstep(-5.0, 75.0, z));
      float straps = band(x, 76.0, 15.0);
      upper = min(brief, max(neckline - y, straps));
      if (top == 3.0) {
        float side = length(vec2(z / 49.0, (y - 200.0) / 86.0)) - 1.0;
        upper = min(upper, side * 65.0);
        if (front) upper = min(upper, x - 0.19 * (y - 290.0));
        else upper = min(upper, max(275.0 - y, straps));
      }
    } else if (top >= 4.0) {
      float neck = top == 4.0 ? 473.0 : top == 5.0 ? 461.0 : 551.0;
      if (top < 6.0) {
        float rise = smoothstep(13.0, 78.0, x) * (top == 4.0 ? 9.0 : 47.0);
        neck += mix(-40.0, rise, smoothstep(-5.0, 74.0, z));
      }
      upper = min(neck - y, y - (top == 4.0 ? 260.0 : 58.0));
      if (top == 4.0 || top == 5.0) {
        float width = top == 4.0 ? 10.0 : 31.0;
        width += (top == 4.0 ? 26.0 : 40.0) * (1.0 - smoothstep(neck, neck + 54.0, y));
        upper = max(upper, min(y - neck + 15.0, band(x, top == 4.0 ? 70.0 : 91.0, width)));
      }
    }
    upper = min(upper, (woman ? 577.0 : 598.0) - y);
    if (arm) {
      lower = -1000.0;
      upper = top == 7.0 ? y + 32.0 : top == 6.0 ? y - (woman ? 391.0 : 415.0) : -1000.0;
    }
    float seam = max(upper, lower);
    vec3 dye = upper >= lower ? uTop : uBottom;
    if (uPrinted) {
      vec2 uv = vec2(atan(vTailor.x, z) * 0.63662, y / 230.0);
      dye = texture2D(uPrint, uv).rgb;
    }
    if (top == 4.0 && y > 255.0 && y < 271.0) dye = uTrim;
    float aa = clamp(fwidth(seam), 0.6, 2.5);
    float edging = 0.78 + 0.22 * smoothstep(1.0, 4.0, seam);
    clothCoverage = smoothstep(-aa, aa, seam);
    return mix(skinColour, dye * edging, clothCoverage);
  }
`

const cuts = { bikini: 1, swimsuit: 2, cutout: 3, crop: 4, tank: 5, tee: 6, hero: 7 }

export function outfitMaterial(look, shortsLength, print) {
  const skin = skinMaterial(look)
  const cut = cuts[look.top] ?? 0
  const hem = look.bottom === 'leggings' ? 860 : look.bottom === 'tie' ? 1 : shortsLength ? 1000 * shortsLength + 12 : 0
  if (!cut && !hem) return skin
  const material = skin.clone()
  material.onBeforeCompile = shader => {
    shader.uniforms.uCut = { value: new Vector3(Number(look.woman), cut, hem) }
    shader.uniforms.uTop = { value: new Color(cut <= 3 ? look.swim : look.topColor) }
    shader.uniforms.uBottom = { value: new Color(hem === 1 ? look.swim : look.bottomColor) }
    shader.uniforms.uPrint = { value: print }
    shader.uniforms.uPrinted = { value: Boolean(print) }
    shader.uniforms.uTrim = { value: new Color(look.trim) }
    shader.vertexShader = 'varying vec4 vTailor;\nuniform vec3 uCut;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      // Arm joints occupy indices 2 through 7 in the shared skeleton.
      vec4 arms = step(vec4(2.0), skinIndex) - step(vec4(8.0), skinIndex);
      vTailor = vec4(position * 1000.0, dot(arms, skinWeight));
      // Recess only the hidden surface inside rigid outer garments. Both
      // sides of the hem keep their original joint positions and lengths.
      if (vTailor.w < 0.1) {
        float y = vTailor.y;
        if (uCut.z > 1.0 && uCut.z < 400.0) {
          float tuck = smoothstep(-uCut.z - 10.0, -uCut.z + 14.0, y) * (1.0 - smoothstep(58.0, 100.0, y));
          transformed.xz *= 1.0 - 0.23 * tuck;
        }
        if (uCut.y >= 6.0) {
          float tuck = smoothstep(56.0, 99.0, y) * (1.0 - smoothstep(456.0, 556.0, y));
          transformed.xz *= 1.0 - 0.16 * tuck;
          if (position.z > 0.0) transformed.z *= 1.0 - 0.34 * tuck;
        }
      }
    `)
    shader.fragmentShader = fabric + shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      diffuseColor.rgb = wearing(diffuseColor.rgb);
    `).replace('#include <specularmap_fragment>', `
      #include <specularmap_fragment>
      specularStrength *= 1.0 - 0.94 * clothCoverage;
    `)
  }
  material.customProgramCacheKey = () => 'islander-fitted-clothing'
  return material
}
