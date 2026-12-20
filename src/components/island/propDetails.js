/** A single painted mesh of trim per build item, measured in island metres. */
import { beachKit, bloom } from './beachModels'

const sides = [-1, 1]
const cream = '#fff4d8'
const ink = '#25344b'
const gold = '#ffbf34'
const oak = '#985434'
const mint = '#42d4b8'
const rose = '#fa5068'
const tau = Math.PI * 2

function ribbon(put, y, z, size, color) {
  for (const s of sides) {
    put('band', color, 0.079 * size * s, y + 0.04 * size, z, 0.085 * size, 0.12 * size, 0.057 * size, Math.PI / 2, 0.47 * s)
    put('box', color, s * 0.035 * size, y - 0.055 * size, z, 0.041 * size, 0.14 * size, 0.015 * size, 0, 0, s * 0.48)
  }
  put('bud', gold, 0, y, z, 0.044 * size)
}

export function propDetails(type, anchor, scale) {
  const { put, link, finish } = beachKit()
  switch (type) {
    case 'sunbather':
    case 'sunbatherFront':
    case 'sunbatherBoy': {
      const foot = type === 'sunbatherFront' ? 1.22 : 1.12
      for (const s of sides) {
        put('box', cream, 0.96 * s, 0.031, 0, 0.058, 0.009, 0.83)
        put('box', type === 'sunbatherFront' ? cream : type === 'sunbather' ? rose : mint, 0.905 * s, 0.031, 0, 0.02, 0.009, 0.83)
        for (let k = -6; k <= 6; k++) {
          put('box', cream, 1.055 * s, 0.016, k * 0.064, 0.084, 0.02, 0.029)
        }
        for (const side of sides) link(cream, [foot - 0.04, 0.05, 0.12 * s], [foot + 0.02, 0.026, 0.12 * s + 0.043 * side], 0.009)
      }
      break
    }
    case 'deckChair':
      for (const s of sides) {
        const z = s * 0.32
        link(oak, [-0.45, 0.31, z], [-0.92, 0.99, z], 0.032)
        link(oak, [-0.66, 0.03, z], [0.42, 0.32, z], 0.03)
        link(oak, [-0.55, 0.39, z], [0.42, 0.03, z], 0.03)
        put('bud', gold, -0.03, 0.2, z, 0.053)
      }
      put('box', cream, -0.76, 0.85, 0, 0.11, 0.16, 0.54, 0, 0, 0.6)
      break
    case 'drink':
      put('band', mint, 0, 0.33, 0, 0.259, 0.38, 0.259)
      put('band', gold, 0, 0.06, 0, 0.23)
      put('rod', '#8cc83e', 0.132, 0.75, 0.078, 0.087, 0.035, 0.087, 1.45)
      put('rod', '#f7f099', 0.132, 0.75, 0.078, 0.069, 0.038, 0.069, 1.45)
      break
    case 'crab':
      for (const s of sides) {
        put('bud', '#ffbc80', -0.094, 0.259, s * 0.093, 0.045, 0.019, 0.037, -s * 0.42)
        put('bud', '#ffe4aa', 0.012, 0.263, s * 0.118, 0.026, 0.015, 0.025, -s * 0.55)
      }
      put('bud', cream, -0.06, 0.29, 0, 0.036, 0.01, 0.036)
      break
    case 'starfish':
      for (let i = -2; i <= 2; i++) {
        put('bud', i % 2 ? '#f0a787' : cream, 0.316 + i * 0.03, 0.031, 0.21, 0.027, 0.037, 0.079, 0, i * 0.34)
      }
      put('bud', '#d2f5ff', -0.29, 0.05, 0.24, 0.066)
      break
    case 'canoe':
      put('band', oak, 0, 0.196, 0, 0.804, 0.16, 0.265)
      link(oak, [-0.54, 0.25, -0.31], [0.54, 0.25, 0.31], 0.024)
      for (const s of sides) put('bud', gold, 0.57 * s, 0.25, 0.33 * s, 0.176, 0.025, 0.08, 0, -0.51)
      break
    case 'flamingo':
      for (const s of sides) {
        put('bud', cream, 0.339, 1.661, 0.083 * s, 0.031)
        put('bud', ink, 0.35, 1.665, 0.102 * s, 0.017)
        for (let k = 0; k < 3; k++) {
          put('bud', ['#c93568', '#ff537f', '#ffb8cb'][k], -0.09 + k * 0.032, 0.724 + k * 0.056, s * 0.176, 0.235, 0.059, 0.055, 0, 0, 0.19)
        }
      }
      break
    case 'gnome':
      for (const s of sides) {
        put('bud', ink, 0.046 * s, 0.469, 0.087, 0.015, 0.021, 0.014)
        put('bud', oak, s * 0.096, 0.042, 0.1, 0.073, 0.05, 0.093)
        put('bud', '#ffbf92', s * 0.157, 0.196, 0.057, 0.046)
      }
      put('band', gold, 0.019, 0.544, 0, 0.11)
      put('bud', cream, -0.019, 0.864, 0, 0.047)
      break
    case 'balloon':
      put('band', gold, 0, 0.638, 0, 0.462, 0.19, 0.462)
      put('band', rose, 0, 0.296, 0, 0.38, 0.19, 0.38)
      for (let i = 0; i < 10; i++) {
        const a = i * tau / 10
        put('cone', i % 2 ? cream : gold, Math.sin(a) * 0.48, 0.55, Math.cos(a) * 0.48, 0.094, 0.16, 0.03, Math.PI, a)
      }
      put('box', oak, 0, -0.28, 0, 0.252, 0.045, 0.252)
      put('rod', gold, 0, -0.1, 0, 0.042, 0.116, 0.042)
      break
    case 'tent':
      for (const s of sides) for (const z of sides) {
        link(cream, [0, 1.17, 0], [0.83 * s, 0.066, 0.7 * z], 0.012)
        put('rod', oak, 0.83 * s, 0.06, 0.7 * z, 0.033, 0.18, 0.033)
      }
      put('rod', oak, 0, 1.27, 0, 0.024, 0.36, 0.024)
      put('box', rose, 0.158, 1.344, 0, 0.32, 0.16, 0.019)
      break
    case 'bench':
      for (const s of sides) {
        put('box', oak, s * 0.49, 0.46, 0, 0.082, 0.041, 0.33)
        put('rod', oak, s * 0.49, 0.366, 0.119, 0.026, 0.17, 0.026)
        put('box', s === 1 ? mint : gold, s * 0.219, 0.331, 0.012, 0.413, 0.062, 0.28)
      }
      break
    case 'chest':
      for (const s of sides) {
        put('box', gold, s * 0.26, 0.19, 0, 0.046, 0.404, 0.492)
        put('band', gold, s * 0.26, 0.389, 0, 0.228, 0.18, 0.228, 0, 0, Math.PI / 2)
      }
      put('box', gold, 0, 0.362, 0.25, 0.151, 0.18, 0.049)
      put('bud', ink, 0, 0.384, 0.278, 0.027)
      put('box', ink, 0, 0.342, 0.278, 0.031, 0.062, 0.011)
      break
    case 'lighthouse':
      put('band', ink, 0, 2.585, 0, 0.364, 0.127, 0.364)
      for (let k = 0; k < 8; k++) {
        const a = tau * k / 8
        put('rod', ink, Math.cos(a) * 0.364, 2.49, Math.sin(a) * 0.364, 0.015, 0.193, 0.015)
      }
      put('box', ink, 0, 0.201, 0.392, 0.226, 0.46, 0.083)
      for (let i = 0; i < 3; i++) {
        const z = 0.369 - i * 0.036
        put('rod', ink, 0, 0.78 + i * 0.55, z, 0.11, 0.05, 0.11, Math.PI / 2)
        put('rod', '#92e6fb', 0, 0.78 + i * 0.55, z, 0.074, 0.059, 0.074, Math.PI / 2)
      }
      break
    case 'maple':
      for (let k = 0; k < 13; k++) {
        const a = k * 2.4
        const r = 0.42 + (k % 4) * 0.16
        put('bud', k % 2 ? '#f27721' : '#c53f29', Math.cos(a) * r, 0.023, Math.sin(a) * r, 0.071, 0.025, 0.136, 0, a)
      }
      break
    case 'pine':
      for (let k = 0; k < 9; k++) {
        const a = k * 2.4
        const r = 0.77 - (k % 3) * 0.19
        put('bud', k % 2 ? oak : '#704434', Math.cos(a) * r, 0.51 + (k % 3) * 0.67, Math.sin(a) * r, 0.069, 0.13, 0.069)
      }
      break
    case 'cactus':
      bloom(put, 0, 2.145, 0, 0.236, rose)
      bloom(put, 0.63, 1.57, 0, 0.14, '#ffc35c')
      for (let k = 0; k < 18; k++) {
        const a = k * 2.4
        put('bud', cream, 0.25 * Math.sin(a), 0.29 + k * 0.098, 0.25 * Math.cos(a), 0.023, 0.046, 0.023)
      }
      break
    case 'mushrooms':
      for (let k = 0; k < 10; k++) {
        const a = k * 2.4
        put('bud', k % 2 ? '#7ec747' : '#488343', 0.283 * Math.sin(a), 0.086, 0.283 * Math.cos(a), 0.062, 0.169, 0.033, 0, a - Math.PI / 2, -0.75)
      }
      break
    case 'pumpkin':
      for (const s of sides) {
        put('pyramid', ink, s * 0.09, 0.254, 0.254, 0.061, 0.096, 0.062, 0, Math.PI / 4)
        put('bud', '#6fa433', s * 0.082, 0.444, 0, 0.114, 0.025, 0.068, 0, 0, s * 0.4)
      }
      for (let k = -2; k <= 2; k++) {
        put('box', ink, k * 0.046, 0.135 + k * k * 0.008, 0.269 - k * k * 0.004, 0.048, 0.032, 0.046)
      }
      break
    case 'snowman':
      put('rod', ink, 0, 1.325, 0, 0.208, 0.044, 0.208)
      put('rod', ink, 0, 1.436, 0, 0.147, 0.204, 0.147)
      put('rod', rose, 0, 1.382, 0, 0.15, 0.056, 0.15)
      for (const s of sides) {
        link(oak, [0.17 * s, 0.79, 0], [s * 0.394, 0.972, 0], 0.026)
        link(oak, [0.322 * s, 0.91, 0], [s * 0.325, 1.02, 0], 0.019)
      }
      for (let k = -1; k <= 1; k++) put('bud', ink, 0, 0.815 + 0.109 * k, k ? 0.22 : 0.25, 0.033)
      break
    case 'igloo':
      for (let row = 1; row < 5; row++) {
        const y = row * 0.143
        const r = Math.sqrt(0.693 ** 2 - y * y)
        put('band', '#a8d7f0', 0, y, 0, r * 0.904, 0.096, r * 0.904)
      }
      for (let k = -3; k <= 3; k++) {
        const a = k * 0.46
        put('box', k % 2 ? '#bce6f9' : '#e5faff', 0.203 * Math.sin(a), 0.203 * Math.cos(a), 0.927, 0.094, 0.074, 0.128, 0, 0, -a)
      }
      break
    case 'present':
      ribbon(put, 0.38, 0, 1, gold)
      break
    case 'jar':
      put('band', mint, 0, 0.24, 0, 0.245, 0.4, 0.245)
      put('band', cream, 0, 0.318, 0, 0.237)
      for (const s of sides) {
        link('#438142', [0, 0.37, 0], [0.131 * s, 0.75, 0], 0.019)
        bloom(put, 0.13 * s, 0.757, 0, 0.139, s > 0 ? rose : cream)
      }
      break
    case 'cupcake':
      for (let k = 0; k < 28; k++) {
        const a = 2.4 * k
        const r = 0.12 + (k % 7) * 0.042
        const y = 0.387 + Math.sqrt(0.387 ** 2 - r * r)
        put('bud', [mint, rose, gold, '#8661cf'][k % 4], Math.sin(a) * r, y, Math.cos(a) * r, 0.041, 0.014, 0.014, 0, a)
      }
      link('#488343', [0, 0.859, 0], [0.057, 0.979, 0], 0.013)
      break
    case 'candyCane':
      ribbon(put, 0.962, 0.094, 1.45, '#36b682')
      break
    case 'gumdrops':
      for (const drop of anchor.children) {
        for (let k = 0; k < 9; k++) {
          const a = 2.4 * k
          const r = 0.04 + (k % 4) * 0.039
          const y = 1.3 * Math.sqrt(0.171 ** 2 - r * r)
          put('bud', cream, drop.position.x * scale + Math.cos(a) * r, y, drop.position.z * scale + Math.sin(a) * r, 0.016)
        }
      }
      break
    case 'lollipop':
      ribbon(put, 1.71, 0.07, 2.6, rose)
      put('band', gold, 0, 2.43, 0, 0.547, 0.47, 0.547, Math.PI / 2)
      break
    case 'upLogo':
    case 'luksoLogo':
      put('band', type === 'upLogo' ? '#7288ea' : '#fe005b', 0, 0.031, 0, 0.44, 0.3, 0.336)
      for (const s of sides) bloom(put, 0.41 * s, 0.063, 0.16, 0.106, cream)
      break
    default:
      return null
  }
  return finish()
}
