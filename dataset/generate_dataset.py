# AR-IA | Generador de dataset desde escaneos 3D
# Pipeline: OBJ + textura → imágenes 640x640 + anotaciones YOLO
# Fuente: Escáneos CR-Scan Ferret Pro

import os
import sys
import json
import argparse
import numpy as np
from pathlib import Path
from tqdm import tqdm
from PIL import Image, ImageEnhance, ImageFilter
import cv2
import trimesh
import pyrender

# ── Configuración ────────────────────────────────────────────────────────────
IMG_SIZE       = 640          # resolución estándar YOLO
N_ANGLES       = 36           # capturas por vuelta horizontal (cada 10°)
N_ELEVATIONS   = 3            # ángulos de elevación: bajo, medio, alto
N_AUGMENTED    = 5            # variantes de augmentation por render
BBOX_MARGIN    = 0.05         # margen extra alrededor del objeto (5%)

# Fondos sintéticos para augmentation
BG_COLORS = [
    (30,  30,  30),   # negro oscuro
    (200, 200, 200),  # gris claro
    (180, 140, 100),  # tono tierra / motor
    (50,  50,  80),   # azul oscuro
    (220, 220, 180),  # blanco cálido
]

# ── Carga del modelo 3D ───────────────────────────────────────────────────────
def load_mesh(obj_path: str) -> trimesh.Trimesh:
    print(f"  Cargando modelo: {obj_path}")
    mesh = trimesh.load(obj_path, force='mesh')
    
    # Centrar y normalizar escala
    mesh.apply_translation(-mesh.centroid)
    scale = 1.0 / mesh.scale
    mesh.apply_scale(scale)
    
    print(f"  Vértices: {len(mesh.vertices):,} | Caras: {len(mesh.faces):,}")
    return mesh

# ── Configurar escena pyrender ────────────────────────────────────────────────
def setup_scene(mesh: trimesh.Trimesh) -> tuple:
    scene = pyrender.Scene(
        bg_color=[0, 0, 0, 0],  # fondo transparente
        ambient_light=[0.3, 0.3, 0.3]
    )
    
    # Añadir mesh
    render_mesh = pyrender.Mesh.from_trimesh(mesh)
    scene.add(render_mesh)
    
    # Iluminación direccional
    light = pyrender.DirectionalLight(color=[1.0, 1.0, 1.0], intensity=3.0)
    light_pose = np.eye(4)
    light_pose[:3, 3] = [1, 1, 2]
    scene.add(light, pose=light_pose)
    
    # Luz de relleno
    fill_light = pyrender.DirectionalLight(color=[0.8, 0.8, 1.0], intensity=1.5)
    fill_pose = np.eye(4)
    fill_pose[:3, 3] = [-1, -1, 1]
    scene.add(fill_light, pose=fill_pose)
    
    # Cámara
    camera = pyrender.PerspectiveCamera(yfov=np.pi / 4.0)
    
    return scene, camera

# ── Calcular pose de cámara para un ángulo dado ───────────────────────────────
def camera_pose(azimuth_deg: float, elevation_deg: float, distance: float = 2.5) -> np.ndarray:
    az  = np.radians(azimuth_deg)
    el  = np.radians(elevation_deg)
    
    # Posición esférica
    x = distance * np.cos(el) * np.sin(az)
    y = distance * np.sin(el)
    z = distance * np.cos(el) * np.cos(az)
    
    # Matriz look-at
    eye    = np.array([x, y, z])
    target = np.array([0, 0, 0])
    up     = np.array([0, 1, 0])
    
    forward = target - eye
    forward /= np.linalg.norm(forward)
    right = np.cross(forward, up)
    right /= np.linalg.norm(right)
    up = np.cross(right, forward)
    
    pose = np.eye(4)
    pose[:3, 0] =  right
    pose[:3, 1] =  up
    pose[:3, 2] = -forward
    pose[:3, 3] =  eye
    
    return pose

# ── Renderizar desde un ángulo ────────────────────────────────────────────────
def render_view(
    scene: pyrender.Scene,
    camera: pyrender.Camera,
    pose: np.ndarray,
    size: int = IMG_SIZE
) -> np.ndarray:
    
    r = pyrender.OffscreenRenderer(size, size)
    cam_node = scene.add(camera, pose=pose)
    
    color, depth = r.render(
        scene,
        flags=pyrender.RenderFlags.RGBA
    )
    
    scene.remove_node(cam_node)
    r.delete()
    
    return color  # RGBA numpy array

# ── Calcular bounding box YOLO desde máscara alpha ───────────────────────────
def compute_yolo_bbox(rgba: np.ndarray, margin: float = BBOX_MARGIN) -> tuple:
    alpha = rgba[:, :, 3]
    rows  = np.any(alpha > 10, axis=1)
    cols  = np.any(alpha > 10, axis=0)
    
    if not rows.any():
        return None
    
    rmin, rmax = np.where(rows)[0][[0, -1]]
    cmin, cmax = np.where(cols)[0][[0, -1]]
    
    h, w = alpha.shape
    
    # Añadir margen
    pad_h = int((rmax - rmin) * margin)
    pad_w = int((cmax - cmin) * margin)
    rmin  = max(0, rmin - pad_h)
    rmax  = min(h - 1, rmax + pad_h)
    cmin  = max(0, cmin - pad_w)
    cmax  = min(w - 1, cmax + pad_w)
    
    # Formato YOLO: x_center y_center width height (normalizados 0-1)
    x_center = ((cmin + cmax) / 2) / w
    y_center  = ((rmin + rmax) / 2) / h
    bbox_w    = (cmax - cmin) / w
    bbox_h    = (rmax - rmin) / h
    
    return (x_center, y_center, bbox_w, bbox_h)

# ── Compositar objeto sobre fondo ─────────────────────────────────────────────
def composite_on_background(rgba: np.ndarray, bg_color: tuple) -> np.ndarray:
    bg = np.full((IMG_SIZE, IMG_SIZE, 3), bg_color, dtype=np.uint8)
    alpha = rgba[:, :, 3:4] / 255.0
    rgb   = rgba[:, :, :3]
    result = (rgb * alpha + bg * (1 - alpha)).astype(np.uint8)
    return result

# ── Augmentation de imagen ────────────────────────────────────────────────────
def augment_image(img: Image.Image, idx: int) -> Image.Image:
    if idx == 0:
        return img  # original sin cambios
    elif idx == 1:
        return ImageEnhance.Brightness(img).enhance(np.random.uniform(0.7, 1.3))
    elif idx == 2:
        return ImageEnhance.Contrast(img).enhance(np.random.uniform(0.8, 1.4))
    elif idx == 3:
        return img.filter(ImageFilter.GaussianBlur(radius=np.random.uniform(0.5, 1.5)))
    elif idx == 4:
        # Ruido gaussiano
        arr  = np.array(img).astype(np.float32)
        noise = np.random.normal(0, 8, arr.shape)
        return Image.fromarray(np.clip(arr + noise, 0, 255).astype(np.uint8))
    return img

# ── Pipeline principal ────────────────────────────────────────────────────────
def generate_dataset(
    obj_path:        str,
    component_name:  str,
    class_id:        int,
    output_dir:      str,
    n_angles:        int = N_ANGLES,
    n_elevations:    int = N_ELEVATIONS,
    n_augmented:     int = N_AUGMENTED
):
    output_path = Path(output_dir)
    imgs_dir    = output_path / 'images'
    labels_dir  = output_path / 'labels'
    imgs_dir.mkdir(parents=True, exist_ok=True)
    labels_dir.mkdir(parents=True, exist_ok=True)
    
    print(f"\n{'='*60}")
    print(f"  Componente : {component_name}")
    print(f"  Class ID   : {class_id}")
    print(f"  Ángulos    : {n_angles} horizontales × {n_elevations} elevaciones")
    print(f"  Augmented  : {n_augmented} por render")
    total = n_angles * n_elevations * n_augmented * len(BG_COLORS)
    print(f"  Total imgs : {total}")
    print(f"{'='*60}")
    
    # Cargar mesh y preparar escena
    mesh  = load_mesh(obj_path)
    scene, camera = setup_scene(mesh)
    
    # Ángulos de elevación: -15°, 15°, 45°
    elevations = [-15, 15, 45][:n_elevations]
    azimuths   = np.linspace(0, 360, n_angles, endpoint=False)
    
    img_count = 0
    
    pbar = tqdm(total=total, desc=f"  Generando {component_name}")
    
    for elevation in elevations:
        for azimuth in azimuths:
            pose = camera_pose(azimuth, elevation)
            rgba = render_view(scene, camera, pose)
            
            bbox = compute_yolo_bbox(rgba)
            if bbox is None:
                pbar.update(n_augmented * len(BG_COLORS))
                continue
            
            for bg_color in BG_COLORS:
                img_rgb = composite_on_background(rgba, bg_color)
                pil_img = Image.fromarray(img_rgb)
                
                for aug_idx in range(n_augmented):
                    aug_img  = augment_image(pil_img, aug_idx)
                    filename = f"{component_name}_{img_count:05d}"
                    
                    # Guardar imagen
                    aug_img.save(imgs_dir / f"{filename}.jpg", quality=95)
                    
                    # Guardar anotación YOLO
                    with open(labels_dir / f"{filename}.txt", 'w') as f:
                        f.write(f"{class_id} {bbox[0]:.6f} {bbox[1]:.6f} {bbox[2]:.6f} {bbox[3]:.6f}\n")
                    
                    img_count += 1
                    pbar.update(1)
    
    pbar.close()
    print(f"\n  ✅ {img_count} imágenes generadas en {output_path}")
    return img_count

# ── Generar archivo dataset.yaml para YOLO ───────────────────────────────────
def generate_yaml(output_dir: str, classes: list):
    yaml_content = f"""# AR-IA Dataset
# Generado automáticamente desde escaneos CR-Scan Ferret Pro

path: {output_dir}
train: images/train
val:   images/val
test:  images/test

nc: {len(classes)}
names: {json.dumps(classes, ensure_ascii=False)}
"""
    yaml_path = Path(output_dir) / 'dataset.yaml'
    with open(yaml_path, 'w', encoding='utf-8') as f:
        f.write(yaml_content)
    print(f"\n  📄 dataset.yaml generado: {yaml_path}")

# ── CLI ───────────────────────────────────────────────────────────────────────
def main():
    parser = argparse.ArgumentParser(
        description='AR-IA Dataset Generator - Peugeot 5008'
    )
    parser.add_argument('--obj',       required=True, help='Ruta al archivo .obj del escaneo')
    parser.add_argument('--name',      required=True, help='Nombre del componente (sin espacios)')
    parser.add_argument('--class_id',  type=int, required=True, help='ID de clase YOLO')
    parser.add_argument('--output',    default='dataset/annotated', help='Carpeta de salida')
    parser.add_argument('--angles',    type=int, default=N_ANGLES, help='Ángulos horizontales')
    parser.add_argument('--elevations',type=int, default=N_ELEVATIONS, help='Ángulos de elevación')
    parser.add_argument('--augmented', type=int, default=N_AUGMENTED, help='Variantes por render')
    args = parser.parse_args()
    
    generate_dataset(
        obj_path       = args.obj,
        component_name = args.name,
        class_id       = args.class_id,
        output_dir     = args.output,
        n_angles       = args.angles,
        n_elevations   = args.elevations,
        n_augmented    = args.augmented
    )

if __name__ == '__main__':
    main()