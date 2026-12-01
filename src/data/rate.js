/*
 * Valutazione B2B (sezione Record): dati del flusso «Add point».
 * Fonte: wireframe «Add AP simple flow» di Alessandra (Figma Wireframe 1078:11340) e UI della
 * pagina «↳ UI B2B» del file iTRS (1/12/2026). Testi in inglese come l'app.
 * Prototipo: i valori dei 6 ITF senza design sono di esempio (compilazione rapida, D-061/D-062).
 */
import { TRACKS, trackAsRoute } from './garda.js'

// Track su cui avanza il valutatore simulato (la prima del Garda abbastanza lunga)
export function rateItem() {
  const track = TRACKS.find((t) => t.km >= 3) ?? TRACKS[0]
  return trackAsRoute(track)
}

// Intrinsic trail features (7, ordine del wireframe)
export const ITF = [
  { key: 'grade', name: 'Trail grade', short: 'Trail grade' },
  { key: 'width', name: 'Trail width', short: 'Trail width' },
  { key: 'surface', name: 'Trail surface', short: 'Trail surface' },
  { key: 'camber', name: 'Off-camber', short: 'Off-camber' },
  { key: 'corner', name: 'Corner', short: 'Corner' },
  { key: 'obstacle', name: 'Obstacle', short: 'Obstacle' },
  { key: 'photos', name: 'Photos', short: 'Photos' },
]

// Valori di esempio per la compilazione rapida (prototipo): livello + testo a destra
export const QUICK = {
  width: { level: 'blue', value: '0.8 m' },
  surface: { level: 'green', value: 'Hardpack' },
  camber: { level: 'green', value: '5°' },
  corner: { level: 'blue', value: 'Tight' },
  obstacle: { level: 'red', value: 'Roots' },
  photos: { level: null, value: '1 photo' },
}

// Exposure: 4 livelli (colori e forme dei livelli ITRS 1–4)
export const EXPOSURE = [
  { n: 1, level: 'green', name: 'Normal' },
  { n: 2, level: 'blue', name: 'Serious injuries' },
  { n: 3, level: 'red', name: 'Life-threatening' },
  { n: 4, level: 'black', name: 'Fatal' },
]

// Technical trail features: tipi (solo il Jump ha il form, D-061)
export const FEATURE_TYPES = ['Jump', 'Drop', 'Northshore / Skinny', 'Teeter-totter', 'Wallride', 'Pump track', 'Other']

export const JUMP = {
  predictability: [
    { level: 'green', title: 'No change' },
    { level: 'blue', title: 'Little change', detail: 'Visible and predictable' },
    { level: 'red', title: 'Notable change', detail: 'Predictable' },
    { level: 'black', title: 'Significant change', detail: 'Difficult to know how to change' },
    { level: 'orange', title: 'Extreme change', detail: 'Blind and unpredictable' },
  ],
  types: ['Roller', 'Launcher / Kicker', 'Table', 'Double', 'Gap', 'Step-up', 'Step-down', 'Hip', 'Whale-tail', 'Triple', 'Transfer', 'Quark knuckle', 'Other'],
  how: [
    { key: 'mandatory', title: 'Mandatory', detail: 'Affects the rating' },
    { key: 'avoidable', title: 'Avoidable', detail: 'There is a way around it' },
    { key: 'optional', title: 'Optional', detail: 'Out of the main line, does not affect the rating' },
  ],
}

// Ordine dei livelli per il rating del segmento (il più alto vince) [P]
const RANK = { green: 1, blue: 2, red: 3, black: 4, orange: 5 }
export function maxLevel(levels) {
  return levels.filter(Boolean).sort((a, b) => RANK[b] - RANK[a])[0] ?? null
}

// Trail grade: livello dalla pendenza (soglie di esempio per il prototipo) [P]
export function gradeLevel(deg) {
  if (deg < 10) return 'green'
  if (deg < 20) return 'blue'
  if (deg < 30) return 'red'
  return 'black'
}

// Un punto vuoto
export function emptyPoint() {
  return { itf: {}, exposure: null, features: [], wilderness: false, remark: '' }
}

// Il punto si può salvare? Regole di Paolo (D-061): basta un blocco; se inizi gli ITF li fai tutti;
// ITF ed Exposure vanno insieme, in entrambi i sensi; TTF, Wilderness e Remarks sono liberi.
export function pointStatus(p) {
  const itfDone = ITF.filter((f) => p.itf[f.key]).length
  const itfStarted = itfDone > 0
  const any = itfStarted || p.exposure || p.features.length || p.wilderness || p.remark
  const missing = []
  if (itfStarted && itfDone < ITF.length) missing.push(`the other ${ITF.length - itfDone} trail features`)
  if (itfStarted && !p.exposure) missing.push('exposure')
  if (p.exposure && !itfStarted) missing.push('the trail features')
  return { itfDone, canSave: Boolean(any) && missing.length === 0, missing, exposureRequired: itfStarted && !p.exposure, itfRequired: Boolean(p.exposure) && !itfStarted }
}

// Livello di un punto (per il marker e il rating del segmento)
export function pointLevel(p) {
  const lv = ITF.map((f) => p.itf[f.key]?.level)
  return maxLevel(lv) ?? (p.exposure ? EXPOSURE.find((e) => e.n === p.exposure).level : null)
}

// Fingerprint del segmento: un livello per fattore (il più alto tra i punti)
export const FINGERPRINT = [
  ...ITF.filter((f) => f.key !== 'photos').map((f) => ({ key: f.key, name: f.name })),
  { key: 'exposure', name: 'Exposure' },
  { key: 'ttf', name: 'Technical features' },
]
export function fingerprintOf(points) {
  const out = {}
  for (const f of FINGERPRINT) {
    if (f.key === 'exposure') out[f.key] = maxLevel(points.map((p) => p.exposure && EXPOSURE.find((e) => e.n === p.exposure).level))
    else if (f.key === 'ttf') out[f.key] = maxLevel(points.flatMap((p) => p.features.map((x) => x.level)))
    else out[f.key] = maxLevel(points.map((p) => p.itf[f.key]?.level))
  }
  return out
}
