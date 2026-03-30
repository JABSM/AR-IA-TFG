// AR-IA
// Módulo de monitorización de FPS
// Control del objetivo_3 rendimiento ≥30 FPS

export class FPSMonitor {
  constructor() {
    this.fpsDisplay = document.getElementById('fps-counter')
    this.frames = 0
    this.currentFPS = 0
    this.isRunning = false
    this.intervalId = null
    this.fpsDisplay.textContent = '-- FPS'
  }

  start() {
    this.isRunning = true

    // Contar frames con requestAnimationFrame
    const countFrame = () => {
      if (!this.isRunning) return
      this.frames++
      requestAnimationFrame(countFrame)
    }
    requestAnimationFrame(countFrame)

    // Actualizar display cada segundo con setInterval
    this.intervalId = setInterval(() => {
      this.currentFPS = this.frames
      this.frames = 0
      this.updateDisplay()
    }, 1000)

    console.log('Monitor FPS iniciado')
  }

  updateDisplay() {
    //console.log('FPS:', this.currentFPS) // diagnóstico temporal por problemas
    const color = this.currentFPS >= 30 ? '#00ff00' : '#ff4444'
    this.fpsDisplay.style.color = color
    this.fpsDisplay.textContent = `${this.currentFPS} FPS`
  }

  stop() {
    this.isRunning = false
    if (this.intervalId) clearInterval(this.intervalId)
  }

  getFPS() {
    return this.currentFPS
  }
}