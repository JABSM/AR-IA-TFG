import './styles.css'
import { CameraModule } from './modules/camera.js'
import { FPSMonitor } from './modules/fps.js'
import { DatabaseModule } from './modules/database.js'
import { initialComponents, initialProcedures } from './modules/database-seed.js'
import { DetectorModule } from './modules/detector.js'
import { RendererModule } from './modules/renderer.js'

console.log('AR-IA System iniciado')

const camera = new CameraModule()
const fpsMonitor = new FPSMonitor()
const database = new DatabaseModule()
const detector = new DetectorModule()
const renderer = new RendererModule()

async function seedDatabase() {
  const existing = await database.getAllComponents()
  if (existing.length === 0) {
    console.log('Poblando base de datos con datos iniciales...')
    for (const component of initialComponents) {
      await database.addComponent(component)
    }
    for (const procedure of initialProcedures) {
      await database.addProcedure(procedure)
    }
    console.log(`Base de datos poblada: ${initialComponents.length} componentes`)
  } else {
    console.log(`Base de datos: ${existing.length} componentes cargados`)
  }
}

function onDetectionResult(detections) {
  const info = document.getElementById('detection-info')

  if (detections.length === 0) {
    info.textContent = '🔍 Buscando componentes...'
    return
  }

  // Mostrar detección con mayor confianza
  const best = detections.reduce((a, b) =>
    a.confidence > b.confidence ? a : b
  )
  info.textContent = `✅ ${best.label} — ${best.confidence}%`

  // Renderizar todas las detecciones en el canvas
  renderer.render(detections)
}

async function init() {
  const loadingScreen = document.getElementById('loading-screen')

  // 1. Base de datos
  await database.init()
  await seedDatabase()

  // 2. Cámara
  const cameraOK = await camera.init()
  if (!cameraOK) return

  // 3. Renderer
  renderer.init(camera.getVideoElement())

  // 4. Modelo IA
  const modelOK = await detector.init()
  if (!modelOK) return

  // 5. Arrancar sistema
  loadingScreen.style.display = 'none'
  fpsMonitor.start()

  // 6. Detección continua
  detector.startContinuousDetection(
    camera.getVideoElement(),
    onDetectionResult
  )

  console.log('AR-IA System iniciado correctamente')
}

init()