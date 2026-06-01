// AR-IA
// Módulo de fallback QR
// Se activa cuando la confianza del modelo YOLO es inferior al 70%
// o cuando el usuario activa el modo QR forzado con el botón
// Utiliza jsQR para decodificación de códigos QR en navegador
// Formato QR esperado "AR-IA:<componentId>"  ej: "AR-IA:deposito-frenos"

import jsQR from 'jsqr'

const QR_PREFIX     = 'AR-IA:'
const QR_CONFIDENCE = 65

// IDs con guiones — deben coincidir con CLASS_NAMES en detector.js
const COMPONENT_LABELS = {
  'bateria':                   'Batería',
  'filtro-aceite':             'Filtro de Aceite',
  'filtro-aire':               'Filtro de Aire',
  'deposito-refrigerante':     'Depósito Refrigerante',
  'deposito-frenos':           'Depósito de Frenos',
  'deposito-limpiaparabrisas': 'Depósito Limpiaparabrisas',
  'volante':                   'Volante',
  'pedal-freno':               'Pedal de Freno',
  'fusibles-habitaculo':       'Fusibles Habitáculo',
  'fusibles-motor':            'Fusibles Motor',
  'faros-delanteros':          'Faros Delanteros',
  'frenos-delanteros':         'Frenos Delanteros',
}

export class QRFallbackModule {
  constructor() {
    this._scanCanvas     = null
    this._scanCtx        = null
    this._isReady        = false
    this._lastDetectTime = 0
    this._throttleMs     = 200   // máximo 5 lecturas/segundo
    this._SCAN_WIDTH     = 320   // escanear a 320px de ancho — jsQR más rápido
  }

  init() {
    this._scanCanvas = document.createElement('canvas')
    this._scanCtx    = this._scanCanvas.getContext('2d', { willReadFrequently: true })
    this._isReady    = true
    console.log('QR Fallback Module iniciado')
    return true
  }

  // ── Detección QR en un frame de vídeo ──────────────────────────────────────
  // Estrategia de dos intentos:
  //   1. Imagen original reducida a 320px > QR limpio y bien iluminado
  //   2. Umbralización binaria al 50%     > QR desgastado o mala iluminación
  detectFrame(videoElement) {
    if (!this._isReady) return []
    if (videoElement.readyState < 2) return []

    const now = Date.now()
    if (now - this._lastDetectTime < this._throttleMs) return []
    this._lastDetectTime = now

    const vw = videoElement.videoWidth
    const vh = videoElement.videoHeight
    if (!vw || !vh) return []

    // Reducir resolución para escaneo rápido
    const scale = Math.min(1.0, this._SCAN_WIDTH / vw)
    const sw    = Math.floor(vw * scale)
    const sh    = Math.floor(vh * scale)

    if (this._scanCanvas.width !== sw || this._scanCanvas.height !== sh) {
      this._scanCanvas.width  = sw
      this._scanCanvas.height = sh
    }

    this._scanCtx.drawImage(videoElement, 0, 0, sw, sh)
    const imageData = this._scanCtx.getImageData(0, 0, sw, sh)

    // perfMonitor: tiempo total del ciclo de detección QR
    // intento 1 + umbralización + intento 2 si el primero falla
    const tQR = performance.now()

    // Intento 1: imagen original
    let code = jsQR(imageData.data, sw, sh, { inversionAttempts: 'attemptBoth' })

    // Intento 2: umbralización binaria x QR desgastado / baja iluminación
    if (!code) {
      const thresholded = this._threshold(imageData, 128)
      code = jsQR(thresholded.data, sw, sh, { inversionAttempts: 'attemptBoth' })
    }

    // perfMonitor: registrar latencia del ciclo haya o no detección
    if (typeof window !== 'undefined' && window.perfMonitor) {
      window.perfMonitor.record('qr_detect', performance.now() - tQR)
    }

    if (!code) return []

    // Validar prefijo AR-IA
    const data = code.data.trim()
    if (!data.startsWith(QR_PREFIX)) return []

    const componentId = data.slice(QR_PREFIX.length)
    const label       = COMPONENT_LABELS[componentId]

    if (!label) {
      console.warn(`QR Fallback: componentId desconocido → "${componentId}"`)
      return []
    }

    const bbox = this._qrLocationToBbox(code.location, sw, sh, scale)
    console.log(`QR detectado: "${componentId}"`)

    return [{
      label:         componentId,  // ej: 'deposito-frenos'
      displayName:   label,
      confidence:    QR_CONFIDENCE,
      bbox,
      needsFallback: true
    }]
  }

  // ── Umbralización binaria ─────────────────────────────────────────────────
  _threshold(imageData, threshold) {
    const src = imageData.data
    const out = new Uint8ClampedArray(src.length)
    for (let i = 0; i < src.length; i += 4) {
      const luma = 0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2]
      const val  = luma > threshold ? 255 : 0
      out[i] = out[i + 1] = out[i + 2] = val
      out[i + 3] = 255
    }
    return new ImageData(out, imageData.width, imageData.height)
  }

  // ── bbox jsQR > [x, y, w, h] en el espacio del vídeo original ──────────────
  _qrLocationToBbox(location, scanW, scanH, scale) {
    const xs = [
      location.topLeftCorner.x,     location.topRightCorner.x,
      location.bottomRightCorner.x, location.bottomLeftCorner.x,
    ]
    const ys = [
      location.topLeftCorner.y,     location.topRightCorner.y,
      location.bottomRightCorner.y, location.bottomLeftCorner.y,
    ]

    const realW = scanW / scale
    const realH = scanH / scale
    const minX  = Math.max(0,     Math.min(...xs) / scale)
    const minY  = Math.max(0,     Math.min(...ys) / scale)
    const maxX  = Math.min(realW, Math.max(...xs) / scale)
    const maxY  = Math.min(realH, Math.max(...ys) / scale)

    const margin = 20
    return [
      Math.max(0,     minX - margin),
      Math.max(0,     minY - margin),
      Math.min(realW, (maxX - minX) + margin * 2),
      Math.min(realH, (maxY - minY) + margin * 2),
    ]
  }

  isReady() { return this._isReady }
}
