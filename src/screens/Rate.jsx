import { useEffect, useMemo, useRef, useState } from 'react'
import RateMap from '../components/map/RateMap.jsx'
import Icon from '../components/Icon.jsx'
import LevelShape from '../components/LevelShape.jsx'
import { Button } from '../components/Button.jsx'
import { buildRide, rideAt, SPEEDS } from '../data/ride.js'
import { FACTORS } from '../data/itrs.js'
import { FINGERPRINT, emptyPoint, fingerprintOf, maxLevel, pointLevel, pointStatus, rateItem } from '../data/rate.js'
import { haptic } from '../haptic.js'
import { PointSheet, MinimizedPoint, SmallSheet } from './RatePoint.jsx'
import './Rate.css'

/*
 * Valutazione B2B (tab Record). Figma «↳ UI B2B» del file iTRS, 1/12/2026:
 * Start rating → Recording started → Segment open → Add point (sheet) → … → End session.
 * - Il valutatore simulato avanza da solo su una track del Garda (data/ride.js); il pulsante
 *   1×/5×/20× accelera, come nella navigazione. Non è nel design: serve alla prova [P].
 * - Due livelli: in alto la barra Sessione (track), in basso il pannello del segmento (D-063).
 * - Close segment si attiva dal 2° punto (commento di Alessandra, D-062).
 * - Avviso di movimento in pausa: nel prototipo compare dopo 8 s di pausa (simula il GPS) [P].
 */
const LEVEL_NAME = FACTORS.difficulty.names
const TOAST_MS = 3000
const MOVE_ALERT_MS = 8000

export default function Rate({ onModeChange }) {
  const item = useMemo(() => rateItem(), [])
  const ride = useMemo(() => buildRide(item), [item])
  const start = ride.pts[0].lngLat
  const [phase, setPhase] = useState('start')          // start | rec
  useEffect(() => { onModeChange?.(phase === 'rec') }, [phase]) // eslint-disable-line react-hooks/exhaustive-deps

  return phase === 'start'
    ? <StartRating start={start} onStart={() => setPhase('rec')} />
    : <Recording ride={ride} start={start} onExit={() => setPhase('start')} />
}

// 01 · Start rating: mappa chiara, CTA nera sopra la tab bar
function StartRating({ start, onStart }) {
  const [error, setError] = useState(null)
  return (
    <main className="rate-start">
      <RateMap start={start} dark={false} onError={setError} />
      {error && <MapError kind={error} />}
      <div className="rate-start__cta">
        <Button variant="action" onClick={() => { haptic(); onStart() }}>Start rating</Button>
      </div>
    </main>
  )
}

function MapError({ kind }) {
  return <p className="rate-map-error t-sm">{kind === 'key' ? 'Map not available (missing map key).' : 'No connection: the map cannot load.'}</p>
}

function fmtTime(sec) {
  const s = Math.floor(sec)
  const p = (n) => String(n).padStart(2, '0')
  return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`
}
const fmtKm = (km) => `${km.toFixed(1)} km`
const fmtM = (km) => `${Math.round(km * 1000)} m`

function Recording({ ride, start, onExit }) {
  const mapRef = useRef(null)
  const sim = useRef({ t: 0, running: true, speed: SPEEDS[0] })
  const [state, setState] = useState(() => rideAt(ride, 0))
  const [speedAt, setSpeedAt] = useState(0)
  const [paused, setPaused] = useState(false)
  const [error, setError] = useState(null)
  const [follow, setFollow] = useState(true)
  const [toast, setToast] = useState({ text: 'Recording started on Segment 1', id: 1 })
  const [segment, setSegment] = useState({ n: 1, startKm: 0, points: [] })
  const [allPoints, setAllPoints] = useState([])       // per i marker: { lngLat, level }
  const [fpOpen, setFpOpen] = useState(false)
  const [point, setPoint] = useState(null)             // punto aperto: { data, km, lngLat, minimized }
  const [sheet, setSheet] = useState(null)             // null | 'end' | 'wrong'
  const [moving, setMoving] = useState(false)          // avviso di movimento in pausa
  const pausedAny = paused || Boolean(point)
  sim.current.speed = SPEEDS[speedAt]
  sim.current.running = !pausedAny && !sheet

  // Toast temporaneo
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), TOAST_MS)
    return () => clearTimeout(t)
  }, [toast?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Avviso di movimento in pausa (simulato): pausa manuale o punto minimizzato
  const alertable = (paused && !point) || point?.minimized
  useEffect(() => {
    setMoving(false)
    if (!alertable) return
    const t = setTimeout(() => { setMoving(true); haptic() }, MOVE_ALERT_MS)
    return () => clearTimeout(t)
  }, [alertable])

  const segLevel = maxLevel(segment.points.map((p) => p.level))
  const levelRef = useRef(segLevel)
  levelRef.current = segLevel

  // Giro simulato
  useEffect(() => {
    let raf = 0
    let prev = performance.now()
    let lastUi = 0
    const tick = (now) => {
      const dt = Math.min(0.25, (now - prev) / 1000)
      prev = now
      const s = sim.current
      if (s.running && s.t < ride.totalSec) s.t = Math.min(ride.totalSec, s.t + dt * s.speed)
      const st = rideAt(ride, s.t)
      const trace = ride.pts.slice(0, st.index + 1).map((p) => p.lngLat)
      trace.push(st.lngLat)
      mapRef.current?.update(st, trace, levelRef.current)
      if (now - lastUi > 250) { lastUi = now; setState(st) }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [ride])

  useEffect(() => { mapRef.current?.setPoints(allPoints) }, [allPoints])

  const segKm = Math.max(0, state.km - segment.startKm)
  const nPts = segment.points.length
  const canClose = nPts >= 2

  const addPoint = () => {
    haptic()
    setPoint({ data: emptyPoint(), km: segKm, lngLat: state.lngLat, minimized: false })
  }
  const savePoint = (data) => {
    const level = pointLevel(data)
    setSegment((s) => ({ ...s, points: [...s.points, { level, data }] }))
    setAllPoints((a) => [...a, { lngLat: point.lngLat, level }])
    setPoint(null)
    setToast({ text: 'Point saved', id: Date.now() })
    haptic()
  }
  const closeSegment = () => {
    if (!canClose) return
    haptic()
    const n = segment.n + 1
    setSegment({ n, startKm: state.km, points: [] })
    setFpOpen(false)
    setToast({ text: `Segment ${n - 1} closed. Segment ${n} is open`, id: Date.now() })
  }
  const endTrack = () => { setSheet(null); onExit() }
  const deleteSegment = (keepTrack) => {
    setSheet(null)
    if (keepTrack) { onExit(); return }
    // Ho sbagliato strada: si cancella il segmento e si riparte da dove era iniziato
    sim.current.t = ride.pts.find((p) => p.km >= segment.startKm)?.t ?? 0
    setAllPoints((a) => a.slice(0, a.length - segment.points.length))
    setSegment((s) => ({ ...s, points: [] }))
    setToast({ text: `Segment ${segment.n} deleted`, id: Date.now() })
  }

  const fp = fingerprintOf(segment.points.map((p) => p.data))
  const hint = nPts === 0 ? 'Add 2 points to close the segment' : nPts === 1 ? 'Add 1 more point to close the segment' : `Based on ${nPts} points`

  return (
    <main className="rate" data-paused={pausedAny || undefined}>
      <RateMap ref={mapRef} start={start} topPad={200} onError={setError} onFollowChange={setFollow} />
      {error && <MapError kind={error} />}

      {/* Barra Sessione (livello track) o avviso di movimento */}
      {moving ? (
        <MoveAlert
          point={Boolean(point)}
          onPrimary={() => { setMoving(false); if (point) setPoint((p) => ({ ...p, minimized: false })); else setPaused(false) }}
          onSecondary={() => { setMoving(false); if (point) setPoint(null) }}
        />
      ) : (
        <header className="rate-session">
          <div className="rate-session__text">
            <p className="rate-session__label t-sm"><span className={`rate-dot${pausedAny ? ' is-paused' : ''}`} />{pausedAny ? 'Paused' : 'Recording'}</p>
            <p className="rate-session__data"><span className="t-md-em">{fmtTime(sim.current.t)}</span><span className="t-md">{fmtKm(state.km)}</span></p>
          </div>
          <button type="button" className="rate-pill t-sm-em" onClick={() => setSheet('end')}>End session</button>
        </header>
      )}

      {/* Controlli mappa: ricentra e velocità della simulazione */}
      <div className="rate-controls">
        {!follow && <button type="button" className="rate-round" aria-label="Recenter" onClick={() => mapRef.current?.recenter()}><Icon name="target" size={22} /></button>}
        <button type="button" className="rate-round t-xs-em" aria-label="Simulation speed" onClick={() => setSpeedAt((i) => (i + 1) % SPEEDS.length)}>{SPEEDS[speedAt]}×</button>
      </div>

      {/* Toast temporaneo e pannello del segmento, impilati in basso */}
      <div className="rate-bottom">
      {toast && <div key={toast.id} className="rate-toast t-sm-em" role="status">{toast.text}</div>}
      {!point?.minimized && (
        <section className="rate-panel" aria-label={`Segment ${segment.n}`}>
          <button type="button" className="rate-panel__head" onClick={() => setFpOpen((o) => !o)} aria-expanded={fpOpen}>
            <span className="rate-panel__titles">
              <span className="rate-panel__title"><span className="t-md-em">Segment {segment.n}</span><span className="t-sm rate-soft">{fmtM(segKm)}</span></span>
              <span className="rate-panel__block">
                <span className="rate-level t-sm-em">
                  {segLevel ? <LevelShape level={segLevel} size={12} /> : <span className="rate-level__none" />}
                  {segLevel ? LEVEL_NAME[segLevel] : 'Not rated yet'}
                </span>
                <span className="t-sm rate-soft">{hint}</span>
              </span>
            </span>
            <Icon name="chevronDown" size={24} className={fpOpen ? 'is-up' : ''} />
          </button>
          {fpOpen && (
            <ul className="rate-fp">
              {FINGERPRINT.map((f) => (
                <li key={f.key} className={`t-sm${fp[f.key] ? '' : ' rate-soft'}`}>
                  {fp[f.key] ? <LevelShape level={fp[f.key]} size={12} /> : <span className="rate-level__none" />}
                  {f.name}
                </li>
              ))}
            </ul>
          )}
          <div className="rate-actions">
            <RoundAction label="Close segment" disabled={!canClose} onClick={closeSegment} kind="dark"><Pentagon /></RoundAction>
            <RoundAction label={paused ? 'Resume' : 'Pause'} onClick={() => { haptic(); setPaused((p) => !p) }} kind="white"><Icon name={paused ? 'play' : 'pause'} size={24} /></RoundAction>
            <RoundAction label="Add point" onClick={addPoint} kind="blue" disabled={paused}><Icon name="plus" size={24} /></RoundAction>
          </div>
        </section>
      )}
      </div>

      {/* Lo sheet resta montato anche quando è minimizzato: si riapre dove si era rimasti */}
      {point && (
        <PointSheet
          hidden={point.minimized}
          point={point}
          segment={segment.n}
          onChange={(data) => setPoint((p) => ({ ...p, data }))}
          onMinimize={() => setPoint((p) => ({ ...p, minimized: true }))}
          onDiscard={() => { setPoint(null); setToast({ text: 'Point discarded', id: Date.now() }) }}
          onSave={savePoint}
        />
      )}
      {point?.minimized && (
        <MinimizedPoint status={pointStatus(point.data)} onContinue={() => setPoint((p) => ({ ...p, minimized: false }))} />
      )}

      {sheet === 'end' && (
        <SmallSheet onClose={() => setSheet(null)}>
          <h2 className="t-2xl-em">End the session?</h2>
          <p className="t-md rate-sub">{nPts ? `Segment ${segment.n} is still open with ${nPts} point${nPts > 1 ? 's' : ''}. It will be closed and the track saved.` : 'The track will be saved.'}</p>
          <div className="rate-sheet__buttons">
            <Button variant="action" onClick={endTrack}>Close segment and end</Button>
            <Button variant="secondary" onClick={() => setSheet(null)}>Keep recording</Button>
          </div>
          <button type="button" className="rate-link t-sm-em" onClick={() => setSheet('wrong')}>Something went wrong?</button>
        </SmallSheet>
      )}
      {sheet === 'wrong' && <WhatWentWrong segment={segment.n} onClose={() => setSheet(null)} onDelete={(k) => (k === 'all' ? endTrack() : deleteSegment(k === 'save'))} />}
    </main>
  )
}

function Pentagon() {
  return <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2 20.4 9.3 17.2 19.2H6.8L3.6 9.3Z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /></svg>
}

function RoundAction({ label, kind, disabled, onClick, children }) {
  return (
    <button type="button" className={`rate-action rate-action--${kind}`} disabled={disabled} onClick={onClick}>
      <span className="rate-action__btn">{children}</span>
      <span className="t-xs-em">{label}</span>
    </button>
  )
}

function MoveAlert({ point, onPrimary, onSecondary }) {
  return (
    <div className="rate-alert" role="alert">
      <div className="rate-alert__head">
        <Icon name="warning" size={24} />
        <div>
          <p className="t-md-em">You are moving, the recording is paused</p>
          <p className="t-sm">{point ? 'Your point is still open. Finish it or discard it to resume the recording.' : 'Resume to keep recording the segment.'}</p>
        </div>
      </div>
      <div className="rate-alert__actions">
        <button type="button" className="rate-alert__btn t-sm-em" onClick={onSecondary}>{point ? 'Discard' : 'Ignore'}</button>
        <button type="button" className="rate-alert__btn is-dark t-sm-em" onClick={onPrimary}>{point ? 'Back to point' : 'Resume'}</button>
      </div>
    </div>
  )
}

const WRONG = [
  { key: 'restart', title: 'I took a wrong turn', detail: (n) => `Delete Segment ${n} and start it again from where it began.` },
  { key: 'save', title: 'I forgot to close the track', detail: (n) => `Delete Segment ${n} and save the track up to the previous segment.` },
  { key: 'all', title: 'Delete the whole track', detail: () => 'All points and ratings are lost. This can’t be undone.' },
]

function WhatWentWrong({ segment, onClose, onDelete }) {
  const [choice, setChoice] = useState('restart')
  return (
    <SmallSheet onClose={onClose}>
      <div className="rate-sheet__head">
        <h2 className="t-2xl-em">What went wrong?</h2>
        <button type="button" className="rate-close" aria-label="Close" onClick={onClose}><Icon name="closeX" size={20} /></button>
      </div>
      <div className="rate-options">
        {WRONG.map((w) => (
          <button key={w.key} type="button" className={`rate-option${choice === w.key ? ' is-selected' : ''}`} onClick={() => setChoice(w.key)} aria-pressed={choice === w.key}>
            <span className="t-md-em">{w.title}</span>
            <span className="t-sm rate-sub">{w.detail(segment)}</span>
          </button>
        ))}
      </div>
      <SlideToConfirm label={choice === 'all' ? 'Slide to delete the track' : `Slide to delete Segment ${segment}`} onConfirm={() => onDelete(choice)} />
    </SmallSheet>
  )
}

// Slide to delete (commento di Alessandra): si trascina il cerchio fino in fondo
function SlideToConfirm({ label, onConfirm }) {
  const trackRef = useRef(null)
  const [x, setX] = useState(0)
  const drag = useRef(null)
  const max = () => (trackRef.current?.clientWidth ?? 370) - 60
  const down = (e) => { drag.current = { x0: e.clientX - x }; e.currentTarget.setPointerCapture(e.pointerId) }
  const move = (e) => { if (drag.current) setX(Math.max(0, Math.min(max(), e.clientX - drag.current.x0))) }
  const up = () => {
    if (!drag.current) return
    drag.current = null
    if (x >= max() - 4) { haptic(); onConfirm() } else setX(0)
  }
  return (
    <div ref={trackRef} className="rate-slide">
      <span className="rate-slide__label t-sm-em">{label}</span>
      <button
        type="button"
        className="rate-slide__knob"
        style={{ transform: `translateX(${x}px)` }}
        aria-label={label}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onKeyDown={(e) => { if (e.key === 'Enter') onConfirm() }}
      >
        <Icon name="chevronRight" size={24} />
      </button>
    </div>
  )
}
