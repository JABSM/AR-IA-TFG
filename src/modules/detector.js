// AR-IA
// Módulo de detección IA
// Fase B: Modelo YOLO personalizado entrenado con dataset sintético del vehículo
// Objetivo_1: detección ≥85% precisión, fallback QR si confianza <70%
// Proyecto modificado para poder usar boton de activación incluso si confianza >70%

import * as tf from '@tensorflow/tfjs'

// Ruta al modelo exportado en TensorFlow.js acceeso por Vite desde public/
const MODEL_PATH = '/models/best_web_model/model.json'

// Umbral de confianza definido en el proyecto
const CONFIDENCE_THRESHOLD = 0.35

// Dimensión de entrada del modelo YOLO exportado
const INPUT_SIZE = 640

// Clases YOLO personalizadas deben coincidir exactamente con dataset.yaml
// Los class_id no entrenados devuelven confianza baja y se filtran
const CLASS_NAMES = [
  'bateria',                // 0  entrenado
  'filtro-aceite',          // 1  entrenado
  'filtro-aire',            // 2  entrenado
  'deposito-refrigerante',  // 3  entrenado
  'deposito-frenos',        // 4  entrenado
  'deposito-limpiaparab',   // 5  entrenado
  'volante',                // 6  pendiente
  'pedal-freno',            // 7  entrenado
  'fusibles-habitaculo',    // 8  entrenado
  'fusibles-motor',         // 9  entrenado
  'faros-delanteros',       // 10 entrenado
  'frenos-delanteros'       // 11 entrenado
]

// Mapeo clase YOLO, componentId en IndexedDB (VehicleMaintenanceDB)
// Datos técnicos del componente detectado
const CLASS_TO_COMPONENT = {
  'bateria':               'bateria',
  'filtro-aceite':         'filtro-aceite',
  'filtro-aire':           'filtro-aire',
  'deposito-refrigerante': 'deposito-refrigerante',
  'deposito-frenos':       'deposito-frenos',
  'deposito-limpiaparab':  'deposito-limpiaparab',
  'volante':               'volante',
  'pedal-freno':           'pedal-freno',
  'fusibles-habitaculo':   'fusibles-habitaculo',
  'fusibles-motor':        'fusibles-motor',
  'faros-delanteros':      'faros-delanteros',
  'frenos-delanteros':     'frenos-delanteros'
}

export class DetectorModule {
  constructor() {
    this.model       = null
    this.isReady     = false
    this.isDetecting = false
    this.lastDetections = []
    this.onDetection = null // callback externo
  }

  async init() {
    try {
      console.log('Cargando modelo YOLO personalizado...')
      document.getElementById('detection-info').textContent = 'Cargando modelo IA...'

      // Backend WebGL para máximo rendimiento en navegador móvil
      await tf.setBackend('webgl')
      await tf.ready()
      console.log(`TF.js backend: ${tf.getBackend()}`)

      // Cargar modelo YOLO exportado a TensorFlow.js
      this.model = await tf.loadGraphModel(MODEL_PATH)

      // Warmup, primera inferencia con tensor vacío para inicializar GPU
      const warmup = tf.zeros([1, INPUT_SIZE, INPUT_SIZE, 3])
      //await this.model.executeAsync(warmup) // mensajes continuos en la consola
      this.model.execute(warmup)
      warmup.dispose()

      this.isReady = true
      console.log('Modelo YOLO Peugeot 5008 cargado correctamente')
      document.getElementById('detection-info').textContent = 'Sistema listo'
      return true

    } catch (error) {
      console.error('Error al cargar modelo YOLO:', error)
      document.getElementById('detection-info').textContent = 'Error al cargar modelo IA'
      return false
    }
  }

  async detectFrame(videoElement) {
    if (!this.isReady || this.isDetecting) return []
    if (videoElement.readyState < 2) return []

    this.isDetecting = true

    try {
      const [videoW, videoH] = [videoElement.videoWidth, videoElement.videoHeight]

      // Preprocesar frame: resize a 640x640, normalizar 0-1, añadir batch dim
      const inputTensor = tf.tidy(() =>
        tf.image
          .resizeBilinear(tf.browser.fromPixels(videoElement), [INPUT_SIZE, INPUT_SIZE])
          .div(255.0)
          .expandDims(0) // [1, 640, 640, 3]
      )

      // Inferencia output shape: [1, 16, 8400]
      // 16 = 4 (bbox) + 12 (clases) | 8400 = anchors totales
      //const output = await this.model.executeAsync(inputTensor) //mensajes continuos en la consola
      const tInfer = performance.now()
      const output = this.model.execute(inputTensor)
      if (window.perfMonitor) {
        window.perfMonitor.record('inference', performance.now() - tInfer)
      }
      inputTensor.dispose()

      // Extraer tensor y parsear predicciones
      const data = await output.data()
      output.dispose()

      this.lastDetections = this._parsePredictions(data, videoW, videoH)

      // Notificar al sistema si hay callback registrado
      if (this.onDetection && this.lastDetections.length > 0) {
        this.onDetection(this.lastDetections)
      }

      return this.lastDetections

    } catch (error) {
      console.error('Error en detección:', error)
      return []
    } finally {
      // Libera frame para cumplir el RGPD (Art. 5.1.c), ninguna imagen se almacena 
      this.isDetecting = false
    }
  }

  // Parsear output YOLO [1, 16, 8400] array de detecciones
  // Formato output cada columna de 8400 es un anchor
  // Filas 0-3 cx, cy, w, h (normalizados 0-1 respecto a INPUT_SIZE)
  // Filas 4-15 scores por clase (12 clases)
  _parsePredictions(data, videoW, videoH) {
    const numAnchors = 8400
    const numClasses = CLASS_NAMES.length // 12
    const detections = []

    for (let i = 0; i < numAnchors; i++) {
      // Extraer scores de las 12 clases para este anchor
      let maxScore = 0
      let maxClassIdx = -1

      for (let c = 0; c < numClasses; c++) {
        const score = data[(4 + c) * numAnchors + i]
        if (score > maxScore) {
          maxScore = score
          maxClassIdx = c
        }
      }

      // Filtrar por umbral de confianza
      if (maxScore < CONFIDENCE_THRESHOLD) continue

      // Extraer bbox cx, cy, w, h normalizados respecto a INPUT_SIZE
      const cx = data[0 * numAnchors + i]
      const cy = data[1 * numAnchors + i]
      const w  = data[2 * numAnchors + i]
      const h  = data[3 * numAnchors + i]

      // Convertir a coordenadas de píxel del vídeo original
      const scaleX = videoW / INPUT_SIZE
      const scaleY = videoH / INPUT_SIZE

      const x = (cx - w / 2) * scaleX
      const y = (cy - h / 2) * scaleY
      const bw = w * scaleX
      const bh = h * scaleY

      const className   = CLASS_NAMES[maxClassIdx]
      const componentId = CLASS_TO_COMPONENT[className] || null

      detections.push({
        label:         className,
        componentId:   componentId,
        originalLabel: className,
        confidence:    Math.round(maxScore * 100),
        bbox:          [x, y, bw, bh], // [x, y, width, height] compatible con renderer.js
        needsFallback: false
      })
    }

    // Aplicar NMS básico para eliminar duplicados por clase
    return this._nonMaxSuppression(detections)
  }

  // Suppression básico elimina bboxes solapadas de la misma clase
  _nonMaxSuppression(detections, iouThreshold = 0.45) {
    if (detections.length === 0) return []

    // Ordenar por confianza descendente
    detections.sort((a, b) => b.confidence - a.confidence)

    const kept = []

    for (const det of detections) {
      let suppressed = false

      for (const k of kept) {
        if (k.label === det.label && this._iou(det.bbox, k.bbox) > iouThreshold) {
          suppressed = true
          break
        }
      }

      if (!suppressed) kept.push(det)
    }

    return kept
  }

  // Calcular Intersection over Union entre dos bboxes [x, y, w, h]
  _iou(a, b) {
    const ax2 = a[0] + a[2], ay2 = a[1] + a[3]
    const bx2 = b[0] + b[2], by2 = b[1] + b[3]

    const interX = Math.max(0, Math.min(ax2, bx2) - Math.max(a[0], b[0]))
    const interY = Math.max(0, Math.min(ay2, by2) - Math.max(a[1], b[1]))
    const inter  = interX * interY

    const areaA = a[2] * a[3]
    const areaB = b[2] * b[3]

    return inter / (areaA + areaB - inter)
  }

  // Activar detección continua sobre el vídeo
  startContinuousDetection(videoElement, onDetection) {
    this.onDetection = onDetection

    const loop = async () => {
      if (!this.isReady) return
      await this.detectFrame(videoElement)
      requestAnimationFrame(loop)
    }

    requestAnimationFrame(loop)
    console.log('Detección continua YOLO iniciada')
  }

  getLastDetections() {
    return this.lastDetections
  }

  isModelReady() {
    return this.isReady
  }
}
