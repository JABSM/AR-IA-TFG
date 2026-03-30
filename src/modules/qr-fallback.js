// AR-IA
// Módulo de fallback QR
// Se activa cuando la confianza del modelo YOLO es inferior al 70%
// o cuando no se detecta ningún componente por IA
// Utiliza jsQR para decodificación de códigos QR en navegador
// Formato QR esperado: "ARIA:<componentId>"  ej: "ARIA:deposito-frenos"

import jsQR from 'jsqr'

// Prefijo obligatorio para evitar falsos positivos con QR externos
const QR_PREFIX = 'ARIA:'

// Confianza fija asignada a detecciones por QR
// Inferior al umbral YOLO (70%) para indicar que es modo fallback
// pero suficiente para activar el overlay AR
const QR_CONFIDENCE = 65

// Mapeo componentId → etiqueta visible en la UI
// Debe coincidir con CLASS_NAMES en detector.js y con IndexedDB
const COMPONENT_LABELS = {
  'bateria':               'Batería',
  'filtro-aceite':         'Filtro de Aceite',
  'filtro-aire':           'Filtro de Aire',
  'deposito-refrigerante': 'Depósito de Refrigerante',
  'deposito-frenos':       'Depósito de Frenos',
  'deposito-limpiaparab':  'Depósito Limpiaparabrisas',
  'volante':               'Volante',
  'pedal-freno':           'Pedal de Freno',
  'fusibles-habitaculo':   'Fusibles Habitáculo',
  'fusibles-motor':        'Fusibles Motor',
  'faros-delanteros':      'Faros Delanteros',
  'frenos-delanteros':     'Frenos Delanteros',
}

export class QRFallbackModule {
  constructor() {
    this._canvas  = null   // canvas offscreen para extraer pixels del vídeo
    this._ctx     = null
    this._isReady = false
    this._lastComponentId = null  // evitar llamadas repetidas al overlay con el mismo QR
    this._lastDetectTime  = 0
    this._throttleMs = 200         // máximo 5 lecturas/segundo para no sobrecargar CPU
  }

  // ── Inicialización ──────────────────────────────────────────────────────────
  init() {
    // Canvas offscreen para extraer ImageData del frame sin interferir con el render
    this._canvas = document.createElement('canvas')
    this._ctx    = this._canvas.getContext('2d', { willReadFrequently: true })
    this._isReady = true
    console.log('QR Fallback Module iniciado')
    return true
  }

  // ── Detección QR en un frame de vídeo ──────────────────────────────────────
  // Devuelve array de detecciones en el mismo formato que DetectorModule
  // para que renderer.js y ar-overlay.js los procesen sin cambios
  detectFrame(videoElement) {
    if (!this._isReady) return []
    if (videoElement.readyState < 2) return []

    // Throttle: no procesar más de 1 frame cada 200ms
    const now = Date.now()
    if (now - this._lastDetectTime < this._throttleMs) return []
    this._lastDetectTime = now

    const w = videoElement.videoWidth
    const h = videoElement.videoHeight
    if (!w || !h) return []

    // Ajustar canvas al tamaño del vídeo
    if (this._canvas.width !== w || this._canvas.height !== h) {
      this._canvas.width  = w
      this._canvas.height = h
    }

    // Extraer frame actual como ImageData para jsQR
    this._ctx.drawImage(videoElement, 0, 0, w, h)
    const imageData = this._ctx.getImageData(0, 0, w, h)

    // Decodificar QR con jsQR
    const code = jsQR(imageData.data, imageData.width, imageData.height, {
      inversionAttempts: 'dontInvert', // solo QR en negro sobre blanco (sticker estándar)
    })

    if (!code) return []

    // Validar prefijo ARIA: para ignorar QR externos (facturas, webs, etc.)
    const data = code.data.trim()
    if (!data.startsWith(QR_PREFIX)) return []

    const componentId = data.slice(QR_PREFIX.length)
    const label = COMPONENT_LABELS[componentId]

    // Ignorar QR con componentId desconocido
    if (!label) {
      console.warn(`QR Fallback: componentId desconocido → "${componentId}"`)
      return []
    }

    // Calcular bounding box desde las esquinas del QR detectado
    const bbox = this._qrLocationToBbox(code.location, w, h)

    console.log(`QR Fallback: detectado "${componentId}" (confianza: ${QR_CONFIDENCE}%)`)

    return [{
      label:         label,
      componentId:   componentId,
      originalLabel: componentId,
      confidence:    QR_CONFIDENCE,
      bbox:          bbox,       // [x, y, width, height] compatible con renderer.js
      needsFallback: true        // renderer.js dibuja borde naranja discontinuo
    }]
  }

  // ── Convertir location jsQR → bbox YOLO-style [x, y, w, h] ────────────────
  // jsQR devuelve las 4 esquinas del QR en píxeles del frame
  _qrLocationToBbox(location, videoW, videoH) {
    const xs = [
      location.topLeftCorner.x,
      location.topRightCorner.x,
      location.bottomRightCorner.x,
      location.bottomLeftCorner.x,
    ]
    const ys = [
      location.topLeftCorner.y,
      location.topRightCorner.y,
      location.bottomRightCorner.y,
      location.bottomLeftCorner.y,
    ]

    const minX = Math.max(0, Math.min(...xs))
    const minY = Math.max(0, Math.min(...ys))
    const maxX = Math.min(videoW, Math.max(...xs))
    const maxY = Math.min(videoH, Math.max(...ys))

    // Añadir margen visual alrededor del QR detectado
    const margin = 20
    return [
      Math.max(0, minX - margin),
      Math.max(0, minY - margin),
      Math.min(videoW, (maxX - minX) + margin * 2),
      Math.min(videoH, (maxY - minY) + margin * 2),
    ]
  }

  isReady() {
    return this._isReady
  }
}
