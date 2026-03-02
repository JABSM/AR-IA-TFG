import './styles.css'
import { CameraModule } from './modules/camera.js'
import { FPSMonitor } from './modules/fps.js'
import { DatabaseModule } from './modules/database.js'
import { initialComponents, initialProcedures } from './modules/database-seed.js'

console.log('AR-IA System iniciado')

const camera = new CameraModule()
const fpsMonitor = new FPSMonitor()
const database = new DatabaseModule()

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
    console.log(`Base de datos ya contiene ${existing.length} componentes`)
  }
}

async function init() {
  const loadingScreen = document.getElementById('loading-screen')

  await database.init()
  await seedDatabase()

  const cameraOK = await camera.init()

  if (cameraOK) {
    loadingScreen.style.display = 'none'
    document.getElementById('detection-info').textContent = '🔍 Sistema listo'
    fpsMonitor.start()
    console.log('AR-IA System iniciado correctamente')
  }
}

init()