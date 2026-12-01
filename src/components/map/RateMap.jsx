import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import * as maplibregl from 'maplibre-gl'
import { KEY, STYLES } from './MapView.jsx'
import { LEVELS } from '../../data/itrs.js'
import { rideUserElement } from './markers.js'
import './MapView.css'

/*
 * Mappa della valutazione B2B (Record). Figma «↳ UI B2B», schermate Rating (dark mode petrolio).
 * - Velo scuro sopra la mappa (in CSS, .rate-map__veil).
 * - Traccia registrata: contorno bianco 10 + linea 6, grigia finché il segmento non ha rating,
 *   poi col colore del livello del segmento.
 * - Punti (AP): pentagono ITRS col colore del rating del punto, bordo bianco, senza numero.
 * - Punto blu col cono di direzione; la mappa segue il valutatore.
 * `update(state, trace, level)` si chiama dal giro simulato.
 */
const ZOOM = 15.5
const PENTAGON = 'M12 2.4 21.6 9.4 17.9 20.6H6.1L2.4 9.4Z'

function apElement(level) {
  const el = document.createElement('div')
  el.className = 'rate-ap'
  el.setAttribute('role', 'img')
  el.setAttribute('aria-label', 'Assessment point')
  el.innerHTML = `<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
    <path d="${PENTAGON}" fill="${level ? LEVELS[level].color : 'var(--text-soft-500)'}" stroke="var(--stroke-white-0)" stroke-width="2.4" stroke-linejoin="round"/></svg>`
  return el
}

const RateMap = forwardRef(function RateMap({ start, topPad = 0, dark = true, onError, onFollowChange }, ref) {
  const containerRef = useRef(null)
  const mapRef = useRef(null)
  const userRef = useRef(null)
  const apsRef = useRef([])
  const live = useRef({ follow: true, bearing: 0, state: null, trace: [], level: null })
  const props = useRef({})
  props.current = { topPad, onError, onFollowChange }

  const setTrace = () => {
    const map = mapRef.current
    const l = live.current
    if (!map?.getSource('rate-trace')) return
    const coords = l.trace.length > 1 ? l.trace : [start, start]
    map.getSource('rate-trace').setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: coords } })
    map.setPaintProperty('rate-trace-line', 'line-color', l.level ? LEVELS[l.level].hex : '#8E8E93')
  }

  const draw = (force) => {
    const map = mapRef.current
    const l = live.current
    if (!map || !l.state) return
    userRef.current?.setLngLat(l.state.lngLat)
    setTrace()
    if (l.follow) {
      const diff = ((l.state.heading - l.bearing + 540) % 360) - 180
      l.bearing = (l.bearing + diff * (force ? 1 : 0.12) + 360) % 360
      map.jumpTo({ center: l.state.lngLat, bearing: l.bearing, padding: { top: props.current.topPad, bottom: 0, left: 0, right: 0 } })
    }
    userRef.current?.getElement()?.style.setProperty('--cone', `${l.state.heading - map.getBearing()}deg`)
  }

  useImperativeHandle(ref, () => ({
    update(state, trace, level) {
      const l = live.current
      l.state = state; l.trace = trace; l.level = level
      draw(false)
    },
    // Punti della sessione: [{ lngLat, level }]
    setPoints(points) {
      const map = mapRef.current
      for (const m of apsRef.current) m.remove()
      apsRef.current = map ? points.map((p) => new maplibregl.Marker({ element: apElement(p.level) }).setLngLat(p.lngLat).addTo(map)) : []
    },
    recenter() {
      live.current.follow = true
      props.current.onFollowChange?.(true)
      draw(true)
    },
  }), [start]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!KEY) { onError?.('key'); return }
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: STYLES.topo(KEY),
      center: start,
      zoom: ZOOM,
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      maxPitch: 0,
      fadeDuration: 0,
    })
    map.touchZoomRotate.disableRotation()
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'top-right')
    mapRef.current = map
    userRef.current = new maplibregl.Marker({ element: rideUserElement() }).setLngLat(start).addTo(map)

    map.on('style.load', () => {
      map.addSource('rate-trace', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: [start, start] } } })
      map.addLayer({ id: 'rate-trace-casing', type: 'line', source: 'rate-trace', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#FFFFFF', 'line-width': 10 } })
      map.addLayer({ id: 'rate-trace-line', type: 'line', source: 'rate-trace', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#8E8E93', 'line-width': 6 } })
      draw(true)
    })
    // Attribuzione chiusa all'avvio: si vede solo la «i», come nella navigazione
    map.once('load', () => {
      containerRef.current?.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show')
    })
    map.on('dragstart', (e) => {
      if (!e.originalEvent) return
      live.current.follow = false
      props.current.onFollowChange?.(false)
    })
    map.on('error', (e) => {
      const status = e?.error?.status
      if (status === 401 || status === 403) props.current.onError?.('key')
      else if (!map.isStyleLoaded() && !map.loaded()) props.current.onError?.('network')
    })
    const ro = new ResizeObserver(() => map.resize())
    ro.observe(containerRef.current)
    return () => { ro.disconnect(); map.remove(); mapRef.current = null }
  }, [start]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className={`rate-map${dark ? ' is-dark' : ''}`}>
      <div ref={containerRef} className="map-view rate-map__canvas" role="application" aria-label="Rating map" />
      <div className="rate-map__veil" aria-hidden="true" />
    </div>
  )
})

export default RateMap
