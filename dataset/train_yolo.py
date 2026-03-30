# AR-IA
# Entrenamiento del modelo YOLO personalizado
# Dataset: escaneos CR-Scan Ferret Pro del Peugeot 5008 Allure 2012
# Ejecutar desde: C:\Dev\AR-IA-TFG\
# Uso:
#   Entrenamiento completo (12 componentes):
#     python train_yolo.py
#   Entrenamiento parcial (componentes disponibles hasta ahora):
#     python train_yolo.py --version v2_6componentes
#   Reanudar entrenamiento interrumpido:
#     python train_yolo.py --resume runs/detect/tfg/v1_3componentes/weights/last.pt

import argparse
import shutil
import sys
from datetime import datetime
from pathlib import Path

from ultralytics import YOLO

# ── Rutas del proyecto ────────────────────────────────────────────────────────
DATASET_YAML   = Path('dataset/dataset.yaml')
RUNS_DIR       = Path('runs/detect/tfg')
PRETRAINED     = 'yolov8n.pt'   # nano: mejor ratio rendimiento/tamaño para TF.js en móvil
                                 # alternativa: yolov8s.pt si se necesita más precisión

# ── Hiperparámetros ───────────────────────────────────────────────────────────
EPOCHS    = 100     # early stopping activo, puede parar antes
IMGSZ     = 640     # debe coincidir con IMG_SIZE en generate_dataset.py
BATCH     = 16      # RTX 5080 16GB soporta batch 32, se usa 16 por seguridad
PATIENCE  = 20      # épocas sin mejora antes de parar
WORKERS   = 8       # hilos de carga de datos
DEVICE    = 0       # GPU 0 (RTX 5080)
OPTIMIZER = 'AdamW' # AdamW converge mejor que SGD con datasets sintéticos
LR0       = 0.001   # learning rate inicial
LRF       = 0.01    # factor del learning rate final (lr0 * lrf al final)

def parse_args():
    parser = argparse.ArgumentParser(description='AR-IA YOLO Trainer')
    parser.add_argument(
        '--version', default=None,
        help='Nombre del run (ej: v2_6componentes). Por defecto usa fecha+hora.'
    )
    parser.add_argument(
        '--resume', default=None,
        help='Ruta a last.pt para reanudar entrenamiento interrumpido.'
    )
    parser.add_argument(
        '--epochs', type=int, default=EPOCHS,
        help=f'Número de épocas (default: {EPOCHS})'
    )
    parser.add_argument(
        '--batch', type=int, default=BATCH,
        help=f'Tamaño de batch (default: {BATCH})'
    )
    return parser.parse_args()

def check_dataset(yaml_path: Path):
    """Verifica que el dataset.yaml existe y muestra un resumen."""
    if not yaml_path.exists():
        print(f"\n  ERROR: No se encontró {yaml_path}")
        print(f"  Genera el dataset primero:")
        print(f"    cd dataset && python build_full_dataset.py")
        sys.exit(1)

    import yaml
    with open(yaml_path, 'r', encoding='utf-8') as f:
        data = yaml.safe_load(f)

    dataset_root = Path(data.get('path', '.'))
    n_classes    = data.get('nc', 0)
    class_names  = data.get('names', [])

    # Contar imágenes disponibles
    for split in ['train', 'val', 'test']:
        split_dir = dataset_root / data.get(split, split + '/images')
        count = len(list(split_dir.glob('*.jpg'))) if split_dir.exists() else 0
        print(f"  {split:5s}: {count:,} imágenes")

    print(f"  Clases ({n_classes}): {', '.join(class_names)}")
    return n_classes

def main():
    args = parse_args()

    print("\n" + "="*60)
    print("  AR-IA YOLO Trainer - Peugeot 5008 Allure 2012")
    print("="*60)

    # ── Nombre del run ────────────────────────────────────────────────────────
    if args.resume:
        run_name = None  # Ultralytics gestiona el nombre al reanudar
        print(f"\n  Modo: REANUDAR desde {args.resume}")
    else:
        run_name = args.version or f"v_{datetime.now().strftime('%Y%m%d_%H%M')}"
        print(f"\n  Modo: NUEVO entrenamiento  [{run_name}]")

    # ── Verificar dataset ─────────────────────────────────────────────────────
    print(f"\n  Dataset: {DATASET_YAML}")
    n_classes = check_dataset(DATASET_YAML)

    # ── Cargar modelo ─────────────────────────────────────────────────────────
    if args.resume:
        resume_path = Path(args.resume)
        if not resume_path.exists():
            print(f"\n  ERROR: No se encontró {resume_path}")
            sys.exit(1)
        model = YOLO(str(resume_path))
        print(f"\n  Modelo base: {resume_path}")
    else:
        model = YOLO(PRETRAINED)
        print(f"\n  Modelo base: {PRETRAINED}  (YOLOv8 nano pretrained COCO)")

    # ── Entrenamiento ─────────────────────────────────────────────────────────
    print(f"\n  Iniciando entrenamiento...")
    print(f"  Épocas máx : {args.epochs}  (early stop tras {PATIENCE} sin mejora)")
    print(f"  Batch size : {args.batch}")
    print(f"  Image size : {IMGSZ}px")
    print(f"  Device     : GPU {DEVICE} (RTX 5080)\n")

    results = model.train(
        data      = str(DATASET_YAML),
        epochs    = args.epochs,
        imgsz     = IMGSZ,
        batch     = args.batch,
        patience  = PATIENCE,
        workers   = WORKERS,
        device    = DEVICE,
        optimizer = OPTIMIZER,
        lr0       = LR0,
        lrf       = LRF,
        project   = str(RUNS_DIR),
        name      = run_name,
        resume    = bool(args.resume),
        # Augmentación: desactivar las que ya aplica generate_dataset.py
        # para no duplicar transformaciones sobre imágenes ya augmentadas
        flipud    = 0.0,   # generate_dataset ya aplica flip horizontal
        degrees   = 0.0,   # generate_dataset ya aplica rotación ±8°
        hsv_h     = 0.0,   # generate_dataset ya aplica HSV shift
        hsv_s     = 0.0,
        hsv_v     = 0.1,   # leve variación de brillo permitida
        mosaic    = 0.5,   # mosaico 4-img: útil para diversidad de contexto
        mixup     = 0.0,   # no aplica bien a objetos mecánicos específicos
        # Métricas y guardado
        save      = True,
        save_period = 10,  # checkpoint cada 10 épocas además de best/last
        plots     = True,  # curvas de loss, mAP, PR
        verbose   = True,
    )

    # ── Resumen de resultados ─────────────────────────────────────────────────
    best_pt = Path(results.save_dir) / 'weights' / 'best.pt'

    print("\n" + "="*60)
    print("  ENTRENAMIENTO COMPLETADO")
    print("="*60)
    print(f"  Modelo guardado : {best_pt}")

    if hasattr(results, 'results_dict'):
        metrics = results.results_dict
        map50   = metrics.get('metrics/mAP50(B)',    0)
        map5095 = metrics.get('metrics/mAP50-95(B)', 0)
        prec    = metrics.get('metrics/precision(B)', 0)
        recall  = metrics.get('metrics/recall(B)',    0)
        print(f"\n  mAP@50       : {map50*100:.1f}%  (objetivo ≥85%)")
        print(f"  mAP@50-95    : {map5095*100:.1f}%")
        print(f"  Precisión    : {prec*100:.1f}%")
        print(f"  Recall       : {recall*100:.1f}%")

        if map50 >= 0.85:
            print(f"\n  ✓ Objetivo_1 alcanzado (mAP@50 ≥85%)")
        else:
            print(f"\n  ⚠ Objetivo_1 no alcanzado aún. Considera:")
            print(f"    - Añadir más componentes al dataset")
            print(f"    - Aumentar epochs: python train_yolo.py --resume {best_pt}")
            print(f"    - Cambiar a yolov8s.pt si hay capacidad de cómputo")

    print(f"\n  Para exportar a TF.js:")
    print(f"    python export_tfjs.py --weights {best_pt}")

if __name__ == '__main__':
    main()
