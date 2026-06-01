// AR-IA
// Módulo de base de datos IndexedDB
// VehicleMaintenanceDB - Objetivo_2 recuperación <500ms, offline completo

const DB_NAME = 'VehicleMaintenanceDB'
const DB_VERSION = 1

export class DatabaseModule {
  constructor() {
    this.db = null
  }

  async init() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION)

      // Crear estructura de stores en primera apertura
      request.onupgradeneeded = (event) => {
        const db = event.target.result
        console.log('Creando estructura de VehicleMaintenanceDB...')

        // Store: components
        if (!db.objectStoreNames.contains('components')) {
          const componentStore = db.createObjectStore('components', {
            keyPath: 'id',
            autoIncrement: true
          })
          componentStore.createIndex('name', 'name', { unique: false })
          componentStore.createIndex('category', 'category', { unique: false })
          console.log('Store "components" creado')
        }

        // Store: procedures
        if (!db.objectStoreNames.contains('procedures')) {
          const procedureStore = db.createObjectStore('procedures', {
            keyPath: 'id',
            autoIncrement: true
          })
          procedureStore.createIndex('componentId', 'componentId', { unique: false })
          procedureStore.createIndex('operationType', 'operationType', { unique: false })
          console.log('Store "procedures" creado')
        }

        // Store: models3D
        if (!db.objectStoreNames.contains('models3D')) {
          const models3DStore = db.createObjectStore('models3D', {
            keyPath: 'id',
            autoIncrement: true
          })
          models3DStore.createIndex('componentId', 'componentId', { unique: false })
          console.log('Store "models3D" creado')
        }
      }

      request.onsuccess = (event) => {
        this.db = event.target.result
        console.log('VehicleMaintenanceDB iniciada correctamente')
        resolve(true)
      }

      request.onerror = (event) => {
        console.error('Error al abrir VehicleMaintenanceDB:', event.target.error)
        reject(event.target.error)
      }
    })
  }

  // --- COMPONENTS ---

  async addComponent(component) {
    return this._add('components', component)
  }

  async getComponent(id) {
    return this._get('components', id)
  }

  async getAllComponents() {
    return this._getAll('components')
  }

  // --- PROCEDURES ---

  async addProcedure(procedure) {
    return this._add('procedures', procedure)
  }

  async getProceduresByComponent(componentId) {
    return this._getByIndex('procedures', 'componentId', componentId)
  }

  // --- MODELS 3D ---

  async addModel3D(model) {
    return this._add('models3D', model)
  }

  async getModel3DByComponent(componentId) {
    return this._getByIndex('models3D', 'componentId', componentId)
  }

  // --- MÉTODOS INTERNOS ---

  _add(storeName, data) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(storeName, 'readwrite')
      const store = tx.objectStore(storeName)
      const request = store.add(data)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  }

  _get(storeName, id) {
    const t0 = performance.now()
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(storeName, 'readonly')
      const store = tx.objectStore(storeName)
      const request = store.get(id)
      request.onsuccess = () => {
        if (window.perfMonitor) {
          window.perfMonitor.record('db_query', performance.now() - t0)
        }
        resolve(request.result)
      }
      request.onerror = () => reject(request.error)
    })
  }

  _getAll(storeName) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(storeName, 'readonly')
      const store = tx.objectStore(storeName)
      const request = store.getAll()
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  }

  _getByIndex(storeName, indexName, value) {
    const t0 = performance.now()
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(storeName, 'readonly')
      const store = tx.objectStore(storeName)
      const index = store.index(indexName)
      const request = index.getAll(value)
      request.onsuccess = () => {
        if (window.perfMonitor) {
          window.perfMonitor.record('db_query', performance.now() - t0)
        }
        resolve(request.result)
      }
      request.onerror = () => reject(request.error)
    })
  }
}