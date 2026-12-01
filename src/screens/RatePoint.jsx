import { useEffect, useRef, useState } from 'react'
import Icon from '../components/Icon.jsx'
import LevelShape from '../components/LevelShape.jsx'
import { Button } from '../components/Button.jsx'
import { Switch } from '../components/Controls.jsx'
import { FACTORS } from '../data/itrs.js'
import { EXPOSURE, FEATURE_TYPES, ITF, JUMP, QUICK, gradeLevel, pointLevel, pointStatus } from '../data/rate.js'
import { haptic } from '../haptic.js'

/*
 * Punto (AP): sheet alto sopra la mappa del Rating (D-065, Figma «↳ UI B2B»).
 * - La maniglia non chiude mai: trascinando in giù lo sheet si riduce a una barra (MinimizedPoint).
 * - Hub: lista piatta stile AllTrails, ordine libero; stato a sinistra (fatto / da fare / Required);
 *   «Intrinsic trail features» è un accordion che a 7 su 7 si chiude in una riga di riepilogo.
 * - Dettagli come pagine dentro lo sheet: Trail grade (disegnato), gli altri 6 ITF in
 *   compilazione rapida (D-062), Exposure, Jump. Sheet piccoli: tipo di feature, Discard,
 *   Save this point?, misura della rete (2.5 s).
 */
const LEVEL_NAME = FACTORS.difficulty.names
const SAVING_MS = 2500

export function PointSheet({ hidden, point, segment, onChange, onMinimize, onDiscard, onSave }) {
  const [view, setView] = useState('hub')       // hub | itf:<key> | exposure | jump
  const [overlay, setOverlay] = useState(null)  // null | type | discard | save | saving
  const [itfOpen, setItfOpen] = useState(true)
  const data = point.data
  const st = pointStatus(data)
  const scrollRef = useRef(null)
  useEffect(() => { scrollRef.current?.scrollTo(0, 0) }, [view])
  // a 7 su 7 la sezione si chiude da sola
  const prevDone = useRef(st.itfDone)
  useEffect(() => { if (st.itfDone === ITF.length && prevDone.current < ITF.length) setItfOpen(false); prevDone.current = st.itfDone }, [st.itfDone])

  // Maniglia: trascinata in giù di oltre 80 px → minimizza
  const drag = useRef(null)
  const [dy, setDy] = useState(0)
  const handle = {
    onPointerDown: (e) => { drag.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId) },
    onPointerMove: (e) => { if (drag.current != null) setDy(Math.max(0, e.clientY - drag.current)) },
    onPointerUp: () => { if (drag.current == null) return; drag.current = null; if (dy > 80) onMinimize(); setDy(0) },
  }

  const set = (patch) => onChange({ ...data, ...patch })
  const setItf = (key, v) => set({ itf: { ...data.itf, [key]: v } })
  const at = `Segment ${segment}, at ${Math.round(point.km * 1000)} m`

  const save = () => {
    setOverlay('saving')
    setTimeout(() => onSave(data), SAVING_MS)
  }

  let body
  if (view === 'hub') body = <Hub data={data} st={st} at={at} itfOpen={itfOpen} onToggleItf={() => setItfOpen((o) => !o)} onOpen={setView} onAddFeature={() => setOverlay('type')} onClose={() => setOverlay('discard')} onToggleOptional={(k) => set({ [k]: !data[k] })} />
  else if (view === 'itf:grade') body = <TrailGrade at={at} value={data.itf.grade} onBack={() => setView('hub')} onSave={(v, next) => { setItf('grade', v); setView(next ? 'itf:width' : 'hub') }} />
  else if (view.startsWith('itf:')) {
    const key = view.slice(4)
    const i = ITF.findIndex((f) => f.key === key)
    const next = ITF.slice(i + 1).find((f) => !data.itf[f.key])
    body = <QuickItf at={at} item={ITF[i]} index={i} next={next} value={data.itf[key]} onBack={() => setView('hub')} onSave={(v, goNext) => { setItf(key, v); setView(goNext && next ? `itf:${next.key}` : 'hub') }} />
  } else if (view === 'exposure') body = <Exposure at={at} value={data.exposure} onBack={() => setView('hub')} onSave={(n) => { set({ exposure: n }); setView('hub') }} />
  else if (view === 'jump') body = <Jump at={at} n={data.features.length + 1} onBack={() => setView('hub')} onSave={(f) => { set({ features: [...data.features, f] }); setView('hub') }} />

  return (
    <>
      <div className={`rate-scrim${hidden ? ' is-hidden' : ''}`} aria-hidden="true" />
      <div className={`rate-sheet${hidden ? ' is-hidden' : ''}`} role="dialog" aria-label="New point" style={dy ? { transform: `translateY(${dy}px)`, transition: 'none' } : undefined}>
        <div className="rate-sheet__grab" {...handle}><span className="rate-handle" /></div>
        <div ref={scrollRef} className="rate-sheet__scroll">{body}</div>
        {view === 'hub' && (
          <div className="rate-sheet__bar">
            {!st.canSave && st.missing.length > 0 && <p className="t-sm rate-sub rate-center">Complete {st.missing.join(' and ')} to save</p>}
            <Button variant="action" disabled={!st.canSave} onClick={() => setOverlay('save')}>Save point</Button>
          </div>
        )}
      </div>

      {overlay === 'type' && <FeatureType onClose={() => setOverlay(null)} onPick={(t) => { setOverlay(null); if (t === 'Jump') setView('jump') }} />}
      {overlay === 'discard' && (
        <SmallSheet onClose={() => setOverlay(null)}>
          <h2 className="t-2xl-em">Discard this point?</h2>
          <p className="t-md rate-sub">Everything you entered for this point will be lost.</p>
          <div className="rate-sheet__buttons">
            <Button variant="action" onClick={() => setOverlay(null)}>Keep editing</Button>
            <Button variant="secondary" onClick={onDiscard}>Discard point</Button>
          </div>
        </SmallSheet>
      )}
      {overlay === 'save' && (
        <SmallSheet onClose={() => setOverlay(null)}>
          <h2 className="t-2xl-em">Save this point?</h2>
          <ul className="rate-summary">
            {st.itfDone > 0 && <li><span className="t-md">Intrinsic trail features</span><span className="t-md rate-sub">{LEVEL_NAME[pointLevel({ ...data, exposure: null })] ?? `${st.itfDone} of 7`}</span></li>}
            {data.exposure && <li><span className="t-md">Exposure</span><span className="t-md rate-sub">{EXPOSURE.find((e) => e.n === data.exposure).name}</span></li>}
            {data.features.map((f) => <li key={f.name}><span className="t-md">{f.name}</span><span className="t-md rate-sub">{f.summary}</span></li>)}
            {data.wilderness && <li><span className="t-md">Wilderness</span><span className="t-md rate-sub">Added</span></li>}
            {data.remark && <li><span className="t-md">Remarks</span><span className="t-md rate-sub">Added</span></li>}
          </ul>
          <div className="rate-sheet__buttons">
            <Button variant="action" onClick={save}>Save point</Button>
            <Button variant="secondary" onClick={() => setOverlay(null)}>Keep editing</Button>
          </div>
        </SmallSheet>
      )}
      {overlay === 'saving' && (
        <SmallSheet onClose={() => {}} className="rate-saving">
          <span className="rate-spinner" aria-hidden="true" />
          <h2 className="t-2xl-em">Saving the point</h2>
          <p className="t-md rate-sub rate-center">Measuring the mobile reception here. Stay still for a few seconds.</p>
        </SmallSheet>
      )}
    </>
  )
}

export function MinimizedPoint({ status, onContinue }) {
  // Si riapre con Continue, con un tocco sulla barra o trascinandola in su (oltre 40 px)
  const drag = useRef(null)
  const [dy, setDy] = useState(0)
  const handle = {
    onPointerDown: (e) => { if (e.target.closest('button')) return; drag.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId) },
    onPointerMove: (e) => { if (drag.current != null) setDy(Math.min(0, e.clientY - drag.current)) },
    onPointerUp: () => {
      if (drag.current == null) return
      drag.current = null
      if (dy < -40 || Math.abs(dy) < 4) onContinue()
      setDy(0)
    },
  }
  return (
    <div className="rate-mini" role="region" aria-label="Open point" {...handle} style={dy ? { transform: `translateY(${dy}px)`, transition: 'none' } : undefined}>
      <span className="rate-handle" aria-hidden="true" />
      <div className="rate-mini__row">
        <div>
          <p className="t-lg-em">New point</p>
          <p className="t-sm rate-sub">{status.itfDone} of 7 trail features</p>
        </div>
        <button type="button" className="rate-pill rate-pill--dark t-sm-em" onClick={onContinue}>Continue</button>
      </div>
    </div>
  )
}

// --- Hub ---
function Status({ state }) {
  if (state === 'done') return <span className="rate-status is-done" aria-label="Done"><Icon name="check" size={14} /></span>
  return <span className="rate-status" aria-label={state === 'required' ? 'Required' : 'To do'} />
}

function Row({ label, state = 'todo', value, onClick, last }) {
  return (
    <button type="button" className={`rate-row${last ? ' is-last' : ''}`} onClick={onClick}>
      <Status state={state} />
      <span className="rate-row__label t-md">{label}</span>
      {state === 'required' ? <span className="rate-tag t-xs-em">Required</span> : <span className={`rate-row__value t-md${state === 'done' ? '' : ' rate-soft'}`}>{value}</span>}
      <Icon name="chevronRight" size={20} />
    </button>
  )
}

function LevelValue({ level, text, name }) {
  return <span className="rate-levelvalue">{text && <span>{text}</span>}{level && <><LevelShape level={level} size={12} />{name ?? LEVEL_NAME[level]}</>}</span>
}

function Hub({ data, st, at, itfOpen, onToggleItf, onOpen, onAddFeature, onClose, onToggleOptional }) {
  const all = st.itfDone === ITF.length
  const itfLevel = pointLevel({ ...data, exposure: null })
  return (
    <div className="rate-page">
      <div className="rate-page__head">
        <div>
          <h2 className="t-2xl-em">New point</h2>
          <p className="t-md rate-sub">{at}</p>
          <span className="rate-paused t-sm-em"><Icon name="pause" size={12} />Recording paused</span>
        </div>
        <button type="button" className="rate-close" aria-label="Discard point" onClick={onClose}><Icon name="closeX" size={20} /></button>
      </div>

      <section className="rate-section">
        <button type="button" className="rate-section__title" onClick={onToggleItf} aria-expanded={itfOpen}>
          <span className="t-lg-em">Intrinsic trail features</span>
          <span className="rate-section__toggle t-md rate-sub">{st.itfDone} of 7<Icon name="chevronDown" size={20} className={itfOpen ? 'is-up' : ''} /></span>
        </button>
        {itfOpen
          ? ITF.map((f, i) => {
              const v = data.itf[f.key]
              return <Row key={f.key} label={f.name} state={v ? 'done' : 'todo'} value={v ? <LevelValue level={v.level} text={v.value} /> : 'Add'} onClick={() => onOpen(`itf:${f.key}`)} last={i === ITF.length - 1} />
            })
          : (
            <button type="button" className="rate-row is-last" onClick={onToggleItf}>
              <Status state={all ? 'done' : 'todo'} />
              <span className="rate-row__label t-md">{all ? 'All 7 rated' : `${st.itfDone} of 7 rated`}</span>
              <span className="rate-row__value t-md"><LevelValue level={itfLevel} /></span>
            </button>
          )}
      </section>

      <section className="rate-section">
        <p className="rate-section__title t-lg-em">Exposure</p>
        <Row label="Exposure rating" state={data.exposure ? 'done' : st.exposureRequired ? 'required' : 'todo'} value={data.exposure ? <LevelValue level={EXPOSURE.find((e) => e.n === data.exposure).level} name={EXPOSURE.find((e) => e.n === data.exposure).name} /> : 'Add'} onClick={() => onOpen('exposure')} last />
      </section>

      <section className="rate-section">
        <p className="rate-section__title t-lg-em"><span>Technical trail features</span>{data.features.length > 0 && <span className="t-md rate-sub">{data.features.length} added</span>}</p>
        {data.features.map((f) => <Row key={f.name} label={f.name} state="done" value={f.summary} onClick={() => {}} />)}
        <button type="button" className="rate-add t-sm-em" onClick={onAddFeature}><Icon name="plus" size={20} />Add feature</button>
      </section>

      <section className="rate-section">
        <p className="rate-section__title t-lg-em">Other</p>
        <Row label="Wilderness" state={data.wilderness ? 'done' : 'todo'} value={data.wilderness ? 'Added' : 'Optional'} onClick={() => onToggleOptional('wilderness')} />
        <Row label="Remarks" state={data.remark ? 'done' : 'todo'} value={data.remark ? 'Added' : 'Optional'} onClick={() => onToggleOptional('remark')} last />
      </section>
    </div>
  )
}

// --- Dettagli ---
function DetailHead({ title, at, progress, onBack }) {
  return (
    <>
      <div className="rate-detail__top">
        <button type="button" className="rate-close" aria-label="Back to point" onClick={onBack}><Icon name="arrowLeft" size={20} /></button>
        {progress && <span className="t-md rate-sub">{progress}</span>}
      </div>
      <div className="rate-detail__title">
        <h2 className="t-2xl-em">{title}</h2>
        <p className="t-md rate-sub">{at}</p>
      </div>
    </>
  )
}

function Field({ title, desc, children }) {
  return (
    <section className="rate-field">
      <p className="t-lg-em">{title}</p>
      {desc && <p className="t-sm rate-sub">{desc}</p>}
      {children}
    </section>
  )
}

function TrailGrade({ at, value, onBack, onSave }) {
  const [deg, setDeg] = useState(value?.deg ?? null)
  const [sliding, setSliding] = useState(false)
  const [speed, setSpeed] = useState(value?.speed ?? false)
  const [slippery, setSlippery] = useState(value?.slippery ?? false)
  const level = deg == null ? null : gradeLevel(deg)
  const v = { level, value: `${deg}°`, deg, speed, slippery }
  return (
    <div className="rate-page">
      <DetailHead title="Trail grade" at={at} progress="1 of 7" onBack={onBack} />
      <Field title={
        <span className="rate-between">
          <span>Slope</span>
          {deg == null
            ? <span className="rate-soft-light">Set the slope</span>
            : <span className="rate-slope-value"><LevelValue level={level} /><span>{deg}°</span></span>}
        </span>
      }>
        <div className="rate-slider">
          {sliding && deg != null && (
            <span className="rate-bubble t-sm-em" style={{ left: `calc(8px + (100% - 16px) * ${deg / 90})` }} aria-hidden="true">
              {deg}°<LevelShape level={level} size={12} />{LEVEL_NAME[level]}
            </span>
          )}
          <input
            className={`rate-range${deg == null ? ' is-empty' : ''}`}
            type="range" min="0" max="90" value={deg ?? 0}
            onChange={(e) => setDeg(Number(e.target.value))}
            onPointerDown={() => { if (deg == null) setDeg(0); setSliding(true) }}
            onPointerUp={() => setSliding(false)} onPointerCancel={() => setSliding(false)} onBlur={() => setSliding(false)}
            aria-label="Slope in degrees" aria-valuetext={deg == null ? 'Not set' : `${deg} degrees, ${LEVEL_NAME[level]}`}
            style={{ '--p': `${((deg ?? 0) / 90) * 100}%` }}
          />
        </div>
        <span className="rate-between t-sm rate-sub"><span>0°</span><span>90°</span></span>
      </Field>
      <Field title="Conditions">
        <div className="rate-switches">
          <label className="rate-switch-row t-md">Strong speed control required<Switch checked={speed} onChange={setSpeed} label="Strong speed control required" /></label>
          <label className="rate-switch-row t-md is-last">Extremely slippery surface<Switch checked={slippery} onChange={setSlippery} label="Extremely slippery surface" /></label>
        </div>
      </Field>
      <Field title="Remark"><textarea className="rate-input" rows={3} placeholder="Add a note (optional)" /></Field>
      <div className="rate-system t-md"><span>System rating</span>{level ? <LevelValue level={level} /> : <span className="rate-soft-light">After the slope</span>}</div>
      <div className="rate-detail__bar">
        <Button variant="secondary" disabled={deg == null} onClick={() => onSave(v, true)}>Next: Trail width</Button>
        <Button variant="action" disabled={deg == null} onClick={() => onSave(v, false)}>Save</Button>
      </div>
    </div>
  )
}

// Compilazione rapida (prototipo): un valore di esempio, si salva con un tocco
function QuickItf({ at, item, index, next, value, onBack, onSave }) {
  const q = QUICK[item.key]
  const [pick, setPick] = useState(value?.level ?? null)
  const [photoAdded, setPhotoAdded] = useState(Boolean(value))
  const photo = item.key === 'photos'
  const v = photo ? { level: null, value: '1 photo' } : { level: pick, value: q.value }
  const filled = photo ? photoAdded : Boolean(pick)
  return (
    <div className="rate-page">
      <DetailHead title={item.name} at={at} progress={`${index + 1} of 7`} onBack={onBack} />
      <p className="rate-note t-sm">Prototype: fields still to be designed. Pick a level to try the flow.</p>
      {photo ? (
        <Field title="Photo"><button type="button" className={`rate-add t-sm-em${photoAdded ? ' is-done' : ''}`} onClick={() => setPhotoAdded(true)}><Icon name={photoAdded ? 'check' : 'camera'} size={20} />{photoAdded ? '1 photo added' : 'Add photo'}</button></Field>
      ) : (
        <Field title="Level">
          <div className="rate-options">
            {['green', 'blue', 'red', 'black'].map((lv) => (
              <button key={lv} type="button" className={`rate-option rate-option--row${pick === lv ? ' is-selected' : ''}`} onClick={() => setPick(lv)} aria-pressed={pick === lv}>
                <LevelShape level={lv} size={14} /><span className="t-md">{LEVEL_NAME[lv]}</span>
              </button>
            ))}
          </div>
        </Field>
      )}
      <div className="rate-detail__bar">
        {next && <Button variant="secondary" disabled={!filled} onClick={() => onSave(v, true)}>Next: {next.short}</Button>}
        <Button variant="action" disabled={!filled} onClick={() => onSave(v, false)}>Save</Button>
      </div>
    </div>
  )
}

function Exposure({ at, value, onBack, onSave }) {
  const [n, setN] = useState(value)
  return (
    <div className="rate-page">
      <DetailHead title="Exposure" at={at} onBack={onBack} />
      <div className="rate-options">
        {EXPOSURE.map((e) => (
          <button key={e.n} type="button" className={`rate-option rate-option--row${n === e.n ? ' is-selected' : ''}`} onClick={() => setN(e.n)} aria-pressed={n === e.n}>
            <LevelShape level={e.level} size={14} /><span className="t-md">{e.name}</span>
          </button>
        ))}
      </div>
      <p className="t-sm rate-sub">From level 3, add the exposed length and a photo.</p>
      <Field title="Remark"><textarea className="rate-input" rows={3} placeholder="Add a note (optional)" /></Field>
      <div className="rate-detail__bar">
        <Button variant="action" disabled={!n} onClick={() => onSave(n)}>Confirm exposure</Button>
      </div>
    </div>
  )
}

function FeatureType({ onClose, onPick }) {
  const [t, setT] = useState(null)
  return (
    <SmallSheet onClose={onClose}>
      <div className="rate-sheet__head">
        <h2 className="t-2xl-em">Add a technical feature</h2>
        <button type="button" className="rate-close" aria-label="Close" onClick={onClose}><Icon name="closeX" size={20} /></button>
      </div>
      <div className="rate-chips">
        {FEATURE_TYPES.map((x) => (
          <button key={x} type="button" className={`rate-chip t-sm-em${t === x ? ' is-selected' : ''}`} onClick={() => setT(x)} aria-pressed={t === x}>
            {x}{t === x && <Icon name="check" size={16} />}
          </button>
        ))}
      </div>
      {t && t !== 'Jump' && <p className="t-sm rate-sub">Only the Jump form is designed for now.</p>}
      <Button variant="action" disabled={t !== 'Jump'} onClick={() => onPick(t)}>{t ? `Continue with ${t}` : 'Continue'}</Button>
    </SmallSheet>
  )
}

function Jump({ at, n, onBack, onSave }) {
  const [pred, setPred] = useState(null)
  const [types, setTypes] = useState([])
  const [how, setHow] = useState(null)
  const [rollable, setRollable] = useState(false)
  const [photo, setPhoto] = useState(false)
  const toggleType = (x) => setTypes((a) => (a.includes(x) ? a.filter((y) => y !== x) : [...a, x]))
  const ok = Boolean(pred) && types.length > 0 && Boolean(how) && photo
  const save = () => onSave({ name: `Jump ${n}`, level: pred, summary: `${types.join(', ')}, 1 photo` })
  return (
    <div className="rate-page">
      <DetailHead title="Jump" at={at} onBack={onBack} />
      <Field title="Visibility of the landing edge">
        <button type="button" className="rate-input rate-select t-md">Select from the approach<Icon name="chevronDown" size={20} /></button>
      </Field>
      <Field title="Jump predictability" desc="How much the direction or bike position must change, and how visible it is before the jump.">
        <div className="rate-options">
          {JUMP.predictability.map((p) => (
            <button key={p.level} type="button" className={`rate-option rate-option--row${pred === p.level ? ' is-selected' : ''}`} onClick={() => setPred(p.level)} aria-pressed={pred === p.level}>
              <LevelShape level={p.level} size={14} />
              <span className="rate-option__text"><span className="t-md">{p.title}</span>{p.detail && <span className="t-sm rate-sub">{p.detail}</span>}</span>
            </button>
          ))}
        </div>
      </Field>
      <Field title="Measures">
        <div className="rate-grid">
          <label className="t-sm rate-sub">Take-off angle (°)<input className="rate-input" inputMode="numeric" placeholder="0 to 90" /></label>
          <label className="t-sm rate-sub">Lip height (m)<input className="rate-input" inputMode="decimal" placeholder="0.00 to 2.00" /></label>
          <label className="t-sm rate-sub">Distance to safe landing (m)<input className="rate-input" inputMode="decimal" placeholder="0.0" /></label>
          <label className="t-sm rate-sub">Landing edge width (m)<input className="rate-input" inputMode="decimal" placeholder="0.0" /></label>
        </div>
        <label className="rate-switch-row t-md is-last">Rollable<Switch checked={rollable} onChange={setRollable} label="Rollable" /></label>
      </Field>
      <Field title="Jump type" desc="Select at least one.">
        <div className="rate-chips">
          {JUMP.types.map((x) => (
            <button key={x} type="button" className={`rate-chip t-sm-em${types.includes(x) ? ' is-selected' : ''}`} onClick={() => toggleType(x)} aria-pressed={types.includes(x)}>
              {x}{types.includes(x) && <Icon name="check" size={16} />}
            </button>
          ))}
        </div>
      </Field>
      <Field title="How is the jump?">
        <div className="rate-options">
          {JUMP.how.map((h) => (
            <button key={h.key} type="button" className={`rate-option${how === h.key ? ' is-selected' : ''}`} onClick={() => setHow(h.key)} aria-pressed={how === h.key}>
              <span className="t-md">{h.title}</span><span className="t-sm rate-sub">{h.detail}</span>
            </button>
          ))}
        </div>
      </Field>
      <Field title="Photo">
        <button type="button" className={`rate-add t-sm-em${photo ? ' is-done' : ''}`} onClick={() => setPhoto(true)}>
          <Icon name={photo ? 'check' : 'camera'} size={20} />{photo ? '1 photo added' : 'Add photo'}
        </button>
      </Field>
      <Field title="Remark"><textarea className="rate-input" rows={3} placeholder="Add a note (optional)" /></Field>
      <div className="rate-detail__bar">
        <Button variant="secondary" onClick={onBack}>Cancel</Button>
        <Button variant="action" disabled={!ok} onClick={() => { haptic(); save() }}>Add feature</Button>
      </div>
    </div>
  )
}

export function SmallSheet({ onClose, children, className = '' }) {
  return (
    <div className="rate-overlay" onClick={onClose}>
      <div className={`rate-small-sheet ${className}`} role="dialog" onClick={(e) => e.stopPropagation()}>
        <span className="rate-handle" aria-hidden="true" />
        {children}
      </div>
    </div>
  )
}

