# Sistema AR-IA para Asistencia en Mantenimiento de vehículos mediante Tecnologías Web

PWA de realidad aumentada e inteligencia artificial para la detección de componentes vehiculares, diseñada para asistir en el mantenimiento del vehículo directamente desde el navegador, sin instalación ni hardware especializado.

---

## ¿Qué hace?

- **Detecta** Los componentes del vehículo mediante la cámara del dispositivo (YOLOv8n + TensorFlow.js)
- **Superpone** información técnica en tiempo real sobre el componente detectado (Three.js + WebGL)
- **Funciona offline** tras la primera carga (PWA + Service Worker + IndexedDB)
- **Fallback QR** Automático cuando la confianza de la IA es inferior al 70 % y manual
- **Privacidad total** Ninguna imagen abandona el dispositivo (edge computing, RGPD Art. 5.1.c)

---

## Stack tecnológico

| Capa | Tecnología |
|---|---|
| Detección IA | YOLOv8n -> TensorFlow.js GraphModel (~6 MB) |
| Realidad aumentada | Three.js + WebGL canvas |
| Base de datos local | IndexedDB (3 object stores) |
| Fallback | jsQR |
| PWA | Service Worker + Web App Manifest |
| Cámara | WebRTC Camera API |

---

## Métricas del modelo

| Métrica | Valor |
|---|---|
| mAP@50 | 0,995 |
| mAP@50-95 | 0,995 |
| Precisión | 0,9997 |
| Recall | 1,0000 |
| Inferencia p50 (Samsung S26 Ultra) | 14,2 ms |
| Framerate p50 | 60 FPS |

Entrenamiento: YOLOv8n preentrenado en COCO · Early stopping · Dataset sintético generado desde escaneos 3D reales (CR-Scan Ferret Pro).

---

## Estructura del repositorio

```
AR-IA-TFG/
├── src/
│   └── modules/
│       ├── camera.js          # Captura WebRTC
│       ├── detector.js        # Inferencia YOLOv8n
│       ├── qr-fallback.js     # Detección QR con jsQR
│       ├── database.js        # IndexedDB
│       ├── database-seed.js   # Datos iniciales
│       ├── ar-overlay.js      # Panel AR (Three.js)
│       ├── renderer.js        # Bucle de renderizado
│       └── perfMonitor.js     # Métricas de rendimiento
├── dataset/
│   ├── generate_dataset.py    # Pipeline de generación sintética
│   ├── add_negatives.py       # Hard negative mining
│   ├── download_backgrounds.py
│   ├── train_yolo.py          # Entrenamiento YOLOv8
│   └── export_tfjs.py         # Exportación a TensorFlow.js
├── public/
│   └── qr-codes/              # Códigos QR de los 12 componentes
├── index.html
├── main.js
└── styles.css
```

---

## Uso

Abre directamente en el navegador (Chrome Android recomendado) o despliega en cualquier servidor estático:

```bash
npm run dev
```

Apunta la cámara a cualquier componente del motor del vehículo. El sistema detecta el componente y muestra el panel AR con información técnica.

---

## Licencia

Dual: **GPL-3.0** para uso libre · Licencia comercial disponible bajo petición.

---
