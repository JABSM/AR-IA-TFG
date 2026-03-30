// AR-IA
// Módulo principal
// Sistema híbrido: detección YOLO primaria + fallback QR cuando confianza < 70%

import './styles.css'
import { CameraModule }    from './modules/camera.js'
import { FPSMonitor }      from './modules/fps.js'
import { DatabaseModule }  from './modules/database.js'
import { initialComponents, initialProcedures } from './modules/database-seed.js'
import { DetectorModule }  from './modules/detector.js'
import { QRFallbackModule } from './modules/qr-fallback.js'
import { RendererModule }  from './modules/renderer.js'
import { AROverlayModule } from './modules/ar-overlay.js'

console.log('AR-IA System iniciado')

const camera     = new CameraModule()
const fpsMonitor = new FPSMonitor()
const database   = new DatabaseModule()
const detector   = new DetectorModule()
const qrFallback = new QRFallbackModule()
const renderer   = new RendererModule()
const arOverlay  = new AROverlayModule()

let dbComponents = [] // cache local de componentes

// ── Estado del sistema de detección ──────────────────────────────────────────
// Controla qué modo está activo en cada momento para el HUD
const DetectionMode = {
  SEARCHING: 'searching', // sin detección activa
  AI:        'ai',        // YOLO superó umbral 70%
  QR:        'qr',        // fallback QR activo
}
let currentMode = DetectionMode.SEARCHING

async function seedDatabase() {
  const existing = await database.getAllComponents()
  if (existing.length === 0) {
    for (const component of initialComponents) await database.addComponent(component)
    for (const procedure of initialProcedures) await database.addProcedure(procedure)
    console.log(`Base de datos poblada: ${initialComponents.length} componentes`)
  } else {
    console.log(`Base de datos: ${existing.length} componentes cargados`)
  }
}

// ── Callback unificado de detección ──────────────────────────────────────────
// Recibe detecciones de YOLO o de QR en el mismo formato
// needsFallback=false → detección IA  |  needsFallback=true → detección QR
function onDetectionResult(detections, source = DetectionMode.AI) {
  const info = document.getElementById('detection-info')

  if (detections.length === 0) {
    if (currentMode !== DetectionMode.SEARCHING) {
      currentMode = DetectionMode.SEARCHING
      info.textContent = '🔍 Buscando componentes...'
    }
    renderer.clear()
    arOverlay.clearAll()
    return
  }

  // Detección con mayor confianza para el HUD inferior
  const best = detections.reduce((a, b) => a.confidence > b.confidence ? a : b)

  // Actualizar HUD según el modo activo
  if (source === DetectionMode.QR) {
    currentMode = DetectionMode.QR
    info.textContent = `📷 QR · ${best.label} — ${best.confidence}%`
  } else {
    currentMode = DetectionMode.AI
    info.textContent = `✅ ${best.label} — ${best.confidence}%`
  }

  // Dibujar bounding boxes (renderer diferencia QR con borde naranja discontinuo)
  renderer.render(detections)

  // Actualizar paneles AR con datos de la BD
  arOverlay.updateDetections(detections, dbComponents)
}

// ── Bucle de detección híbrido ────────────────────────────────────────────────
// 1. YOLO analiza cada frame (requestAnimationFrame, gestionado en detector.js)
// 2. Si YOLO no devuelve detecciones, QR escanea (throttled a 5fps para ahorrar CPU)
function startHybridDetection(videoElement) {
  // Detección YOLO continua — callback se llama solo si hay detecciones
  detector.startContinuousDetection(videoElement, (detections) => {
    if (detections.length > 0) {
      // YOLO encontró algo: notificar y suprimir QR este ciclo
      onDetectionResult(detections, DetectionMode.AI)
    } else {
      // YOLO no detectó nada: intentar QR fallback
      const qrDetections = qrFallback.detectFrame(videoElement)
      onDetectionResult(qrDetections, DetectionMode.QR)
    }
  })

  console.log('Sistema híbrido IA + QR iniciado')
}

// ── Inicialización ────────────────────────────────────────────────────────────
async function init() {
  const loadingScreen = document.getElementById('loading-screen')

  // 1. Base de datos
  await database.init()
  await seedDatabase()
  dbComponents = await database.getAllComponents()

  // 2. Cámara
  const cameraOK = await camera.init()
  if (!cameraOK) return

  // 3. Renderer bounding boxes
  renderer.init(camera.getVideoElement())

  // 4. Overlay AR Three.js
  arOverlay.init()

  // 5. Módulo QR Fallback (síncrono, no requiere carga de modelo)
  qrFallback.init()

  // 6. Modelo IA YOLO
  const modelOK = await detector.init()
  if (!modelOK) return

  // 7. Arrancar sistema
  loadingScreen.style.display = 'none'
  fpsMonitor.start()

  // 8. Detección híbrida continua
  startHybridDetection(camera.getVideoElement())

  console.log('AR-IA System iniciado correctamente')
}

init()
