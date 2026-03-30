// AR-IA
// Módulo de detección IA
// Fase A: Pipeline con COCO-SSD como modelo temporal para probar sistema
// Fase B: Sustitución por modelo YOLO personalizado del Peugeot 5008
// Objetivo_1: detección ≥85% precisión, fallback QR si confianza <70%

import * as tf from '@tensorflow/tfjs'
import * as cocoSsd from '@tensorflow-models/coco-ssd'

// Umbral de confianza definido
const CONFIDENCE_THRESHOLD = 0.70

// Mapeo temporal COCO → componentes vehículo
// En la Fase B se sustituye por clases YOLO personalizadas
// Mapeo temporal COCO → componentes vehículo
const COCO_TO_VEHICLE = {
  'mouse':        { label: 'Filtro de Aire',              componentId: 'filtro-aire' },
  'truck':        { label: 'Vehículo detectado',          componentId: null },
  'bottle':       { label: 'Depósito de Líquido Frenos',  componentId: 'deposito-frenos' },
  'cell phone':   { label: 'Panel de control',            componentId: null },
  'laptop':       { label: 'Depósito de Líquido Frenos',  componentId: 'deposito-frenos' },
  'scissors':     { label: 'Herramienta',                 componentId: null },
  'knife':        { label: 'Herramienta',                 componentId: null }
}

export class DetectorModule {
  constructor() {
    this.model = null
    this.isReady = false
    this.isDetecting = false
    this.lastDetections = []
    this.onDetection = null // callback externo
  }

  async init() {
    try {
      console.log('Cargando modelo TensorFlow.js...')
      document.getElementById('detection-info').textContent = '⏳ Cargando modelo IA...'

      // Configurar backend WebGL para máximo rendimiento en navegador
      await tf.setBackend('webgl')
      await tf.ready()
      console.log(`TF.js backend: ${tf.getBackend()}`)

      // Cargar modelo COCO-SSD temporalmente hasta modelo YOLO propio
      this.model = await cocoSsd.load({
        base: 'mobilenet_v2' // versión ligera para navegador
      })

      this.isReady = true
      console.log('Modelo IA cargado correctamente')
      document.getElementById('detection-info').textContent = '✅ Sistema listo'
      return true

    } catch (error) {
      console.error('Error al cargar modelo IA:', error)
      document.getElementById('detection-info').textContent = '⚠️ Error al cargar modelo IA'
      return false
    }
  }

  async detectFrame(videoElement) {
    if (!this.isReady || this.isDetecting) return []
    if (videoElement.readyState < 2) return []

    this.isDetecting = true

    try {
      // Inferencia sobre el frame actual del vídeo
      const predictions = await this.model.detect(videoElement)

      // Filtrar por umbral de confianza <70%
      const filtered = predictions.filter(p => p.score >= CONFIDENCE_THRESHOLD)

      // Mapear la estructura interna del sistema, pruebas de mapeo DB
      this.lastDetections = filtered.map(p => {
      const mapped = COCO_TO_VEHICLE[p.class] || { label: p.class, componentId: null }
      return {
        label:         mapped.label,
        componentId:   mapped.componentId,   // ← nuevo campo para IndexedDB
        originalLabel: p.class,
        confidence:    Math.round(p.score * 100),
        bbox:          p.bbox,
        needsFallback: p.score < CONFIDENCE_THRESHOLD
        }
      })

      // Notificar al sistema si hay callback registrado
      if (this.onDetection && this.lastDetections.length > 0) {
        this.onDetection(this.lastDetections)
      }

      return this.lastDetections

    } catch (error) {
      console.error('Error en detección:', error)
      return []
    } finally {
      // Liberar frame — RGPD: ninguna imagen se almacena (Art. 5.1.c)
      this.isDetecting = false
    }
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
    console.log('Detección continua iniciada')
  }

  getLastDetections() {
    return this.lastDetections
  }

  isModelReady() {
    return this.isReady
  }
}