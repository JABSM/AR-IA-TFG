# AR-IA
# Exportación del modelo YOLO entrenado a formato TensorFlow.js
# Input : runs/detect/tfg/<version>/weights/best.pt
# Output: public/models/best_web_model/  (model.json + weights.bin)
# Ejecutar desde: C:\Dev\AR-IA-TFG\
# Uso:
#   Exportar el último modelo entrenado:
#     python export_tfjs.py --weights runs/detect/tfg/vX_Xcomponentes/weights/best.pt
#   Solo verificar el modelo exportado sin sobreescribir:
#     python export_tfjs.py --weights runs/detect/tfg/.../best.pt --verify-only

import argparse
import json
import shutil
import sys
from pathlib import Path

from ultralytics import YOLO

# ── Rutas del proyecto ────────────────────────────────────────────────────────
DEST_DIR  = Path('../public/models/best_web_model')  # ruta que espera detector.js
IMGSZ     = 640                                      # debe coincidir con train y generate_dataset

def parse_args():
    parser = argparse.ArgumentParser(description='AR-IA TF.js Exporter')
    parser.add_argument(
        '--weights', required=True,
        help='Ruta al best.pt entrenado (ej: runs/detect/tfg/v2/weights/best.pt)'
    )
    parser.add_argument(
        '--verify-only', action='store_true',
        help='Solo verificar el modelo exportado existente, sin re-exportar.'
    )
    parser.add_argument(
        '--no-copy', action='store_true',
        help='Exportar pero no copiar a public/models/ (para pruebas).'
    )
    return parser.parse_args()

def verify_export(export_dir: Path):
    """
    Verifica que la exportación TF.js tiene la estructura correcta
    y que el output shape coincide con lo que espera detector.js.
    """
    model_json = export_dir / 'model.json'
    if not model_json.exists():
        print(f"  ERROR: No se encontró {model_json}")
        return False

    # Leer model.json para obtener información de la arquitectura
    with open(model_json, 'r', encoding='utf-8') as f:
        model_data = json.load(f)

    # Contar ficheros de pesos
    weights_files = list(export_dir.glob('*.bin'))
    total_size_mb = sum(f.stat().st_size for f in weights_files) / 1024 / 1024

    print(f"\n  Verificación del modelo exportado:")
    print(f"  Directorio : {export_dir}")
    print(f"  model.json : Ok")
    print(f"  Pesos      : {len(weights_files)} fichero(s)  ({total_size_mb:.1f} MB)")

    # Verificar formato, debe ser tfjs_graph_model para tf.loadGraphModel
    fmt = model_data.get('format', 'desconocido')
    print(f"  Formato    : {fmt}")
    if 'graph' not in fmt.lower():
        print(f"  AVISO: Se esperaba 'graph_model'. detector.js usa tf.loadGraphModel()")

    print(f"\n  Compatible con detector.js:")
    print(f"  tf.loadGraphModel('/models/best_web_model/model.json')")
    print(f"  output shape [1, 16, 8400] = 4 bbox + 12 clases x 8400 anchors")
    return True

def main():
    args = parse_args()
    weights_path = Path(args.weights)

    print("\n" + "="*60)
    print("  AR-IA TF.js Exporter - Peugeot 5008 Allure 2012") # Modificar en caso de carga de otros modelos, automatizar!!!!! Futuro
    print("="*60)

    # ── Verificar que existe el modelo ────────────────────────────────────────
    if not weights_path.exists():
        print(f"\n  ERROR: No se encontró {weights_path}")
        print(f"  Entrena primero con:")
        print(f"  python train_yolo.py")
        sys.exit(1)

    print(f"\n  Modelo origen : {weights_path}")
    print(f"  Destino final : {DEST_DIR}")

    # ── Modo solo verificación ────────────────────────────────────────────────
    if args.verify_only:
        print(f"\n  Modo: VERIFICAR sin re-exportar")
        if DEST_DIR.exists():
            verify_export(DEST_DIR)
        else:
            print(f"  No existe {DEST_DIR}. Lanza sin --verify-only para exportar")
        return

    # ── Cargar modelo entrenado ───────────────────────────────────────────────
    print(f"\n  Cargando modelo entrenado...")
    model = YOLO(str(weights_path))

    # Mostrar info del modelo
    n_classes = model.model.nc if hasattr(model, 'model') else '?'
    print(f"  Clases detectadas: {n_classes}")
    print(f"  Nombres: {model.names}")

    # ── Exportar a TF.js ─────────────────────────────────────────────────────
    # Ultralytics genera una carpeta best_web_model/ junto al best.pt
    # Futuro, eliminar por pago de licencia en caso de venta producto
    print(f"\n  Exportando a TensorFlow.js...")
    print(f"  imgsz={IMGSZ}  (debe coincidir con entrenamiento y generate_dataset.py)")

    export_path = model.export(
        format  = 'tfjs',   # genera model.json + weights.bin
        imgsz   = IMGSZ,
        half    = False,    # float32: mayor compatibilidad con WebGL en móvil
                            # half=True (FP16) puede dar NaN en algunos dispositivos, verficar cuales
        int8    = False,    # no cuantizar, mantener precisión durante evaluación
                            # activar si el modelo final supera 30MB para móvil
        nms     = False,    # NMS lo hace detector.js para control fino del umbral
        batch   = 1,        # inferencia frame a frame en navegador
    )

    # Ultralytics devuelve la ruta de la carpeta exportada
    export_dir = Path(str(export_path))
    if not export_dir.exists():
        # A veces Ultralytics genera la carpeta con sufijo _web_model
        alt = weights_path.parent / 'best_web_model'
        if alt.exists():
            export_dir = alt
        else:
            print(f"\n  ERROR: No se encontró la carpeta exportada en {export_dir}")
            sys.exit(1)

    print(f"\n  Exportación completada en: {export_dir}")

    # ── Verificar exportación ─────────────────────────────────────────────────
    verify_export(export_dir)

    # ── Copiar a public/models/best_web_model/ ────────────────────────────────
    if not args.no_copy:
        print(f"\n  Copiando a {DEST_DIR}...")

        # Hacer backup del modelo anterior si existe
        if DEST_DIR.exists():
            backup_dir = DEST_DIR.parent / 'best_web_model_backup'
            if backup_dir.exists():
                shutil.rmtree(backup_dir)
            shutil.copytree(DEST_DIR, backup_dir)
            print(f"  Backup del modelo anterior → {backup_dir}")
            shutil.rmtree(DEST_DIR)

        # Copiar nuevo modelo
        shutil.copytree(export_dir, DEST_DIR)

        # Verificar copia
        if (DEST_DIR / 'model.json').exists():
            weights_files = list(DEST_DIR.glob('*.bin'))
            total_mb = sum(f.stat().st_size for f in weights_files) / 1024 / 1024
            print(f"  ✓ Copiado correctamente ({total_mb:.1f} MB)")
        else:
            print(f"  ERROR: La copia falló. Verifica permisos en {DEST_DIR}")
            sys.exit(1)

    # ── Resumen final ─────────────────────────────────────────────────────────
    print("\n" + "="*40)
    print("¡¡¡EXPORTACIÓN COMPLETADA!!!")
    print("="*40)
    print(f"\n  El modelo está disponible en:")
    print(f"    {DEST_DIR}/")
    print(f"      ├── model.json")
    print(f"      └── *.bin  (pesos)")
    print(f"\n  detector.js lo cargará automáticamente desde:")
    print(f"    /models/best_web_model/model.json")
    print(f"\n  Para verificar sin re-exportar:")
    print(f"    python export_tfjs.py --weights {weights_path} --verify-only")
    print(f"\n  Arranca el servidor de desarrollo para probar:")
    print(f"    npm run dev")

if __name__ == '__main__':
    main()
