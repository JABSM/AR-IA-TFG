# AR-IA
# Generador de dataset desde escaneos 3D
# Pipeline: PLY -> UV por cara + textura PNG -> vertex colors -> 640x640 + YOLO
# Fuente: Escaneos CR-Scan Ferret Pro
# python generate_dataset.py --ply raw/-componente-/-componente-.ply --name -componente- --class_id x

import json
import struct
import random
import argparse
import numpy as np
from pathlib import Path
from tqdm import tqdm
from PIL import Image, ImageEnhance, ImageFilter
Image.MAX_IMAGE_PIXELS = None # Evita limite de PIL
import moderngl

# ── Configuracion ─────────────────────────────────────────────────────────────
IMG_SIZE     = 640       # Definición para evitar saturación memoria en train
N_ANGLES     = 36        # horizontales cada 10 grados
N_ELEVATIONS = 3         # -15, 15, 45 grados
N_AUGMENTED  = 8         # variantes por render
BBOX_MARGIN  = 0.05
SPLIT_TRAIN  = 0.70
SPLIT_VAL    = 0.20
# SPLIT_TEST  = 0.10 # El resto

BG_COLORS = [
    (30,  30,  30),
    (200, 200, 200),
    (180, 140, 100),
    (50,  50,  80),
    (220, 220, 180),
]

# ── Shaders GLSL ──────────────────────────────────────────────────────────────
VERTEX_SHADER = """
    #version 330 core
    in vec3 in_position;
    in vec3 in_color;
    in vec3 in_normal;
    out vec3 v_color;
    out vec3 v_normal;
    out vec3 v_pos;
    uniform mat4 mvp;
    uniform mat4 model;
    void main() {
        gl_Position = mvp * vec4(in_position, 1.0);
        v_color  = in_color;
        v_normal = normalize(mat3(transpose(inverse(model))) * in_normal);
        v_pos    = vec3(model * vec4(in_position, 1.0));
    }
"""

FRAGMENT_SHADER = """
    #version 330 core
    in vec3 v_color;
    in vec3 v_normal;
    in vec3 v_pos;
    out vec4 fragColor;
    uniform vec3 light_dir;
    uniform vec3 cam_pos;
    void main() {
        vec3  n        = normalize(v_normal);
        vec3  l        = normalize(light_dir);
        float ambient  = 0.40;
        float diffuse  = max(dot(n, l), 0.0) * 0.55;
        vec3  view_dir = normalize(cam_pos - v_pos);
        vec3  refl     = reflect(-l, n);
        float specular = pow(max(dot(view_dir, refl), 0.0), 16.0) * 0.15;
        float light    = ambient + diffuse + specular;
        fragColor      = vec4(clamp(v_color * light, 0.0, 1.0), 1.0);
    }
"""

# ── Parser PLY binario con UV por cara ────────────────────────────────────────
def parse_ply(ply_path: str):
    ply_path = Path(ply_path)
    with open(ply_path, 'rb') as f:
        raw = f.read()

    header_end = raw.index(b'end_header\n') + len(b'end_header\n')
    header     = raw[:header_end].decode('ascii', errors='ignore')
    data       = raw[header_end:]

    n_vertices = int(next(l.split()[2] for l in header.splitlines() if l.startswith('element vertex')))
    n_faces    = int(next(l.split()[2] for l in header.splitlines() if l.startswith('element face')))

    tex_name = None
    for line in header.splitlines():
        if 'TextureFile' in line:
            tex_name = line.split()[-1]
            break

    print(f"Vertices: {n_vertices:,}")
    print(f"Caras: {n_faces:,}")
    print(f"Textura: {tex_name or 'no encontrada'}")

    # Vertices: x y z nx ny nz = 6 floats = 24 bytes
    v_bytes  = n_vertices * 24
    v_data   = np.frombuffer(data[:v_bytes], dtype=np.float32).reshape(n_vertices, 6)
    vertices = v_data[:, :3]
    normals  = v_data[:, 3:6]

    # Caras: 1B (n=3) + 3*int32 + 1B (n=6) + 6*float = 38 bytes
    faces    = np.zeros((n_faces, 3), dtype=np.int32)
    face_uvs = np.zeros((n_faces, 3, 2), dtype=np.float32)

    offset = v_bytes
    for i in range(n_faces):
        n_v = struct.unpack_from('B', data, offset)[0]; offset += 1
        idx = struct.unpack_from('3i', data, offset);   offset += 12
        n_u = struct.unpack_from('B', data, offset)[0]; offset += 1
        uvs = struct.unpack_from('6f', data, offset);   offset += 24
        faces[i]    = idx
        face_uvs[i] = np.array(uvs).reshape(3, 2)

    return vertices, normals, faces, face_uvs, tex_name

# ── Baking UV x cara -> colores x vertice ─────────────────────────────────
def bake_vertex_colors(vertices, faces, face_uvs, texture: Image.Image) -> np.ndarray:
    tex_arr = np.array(texture.convert('RGB'), dtype=np.float32)
    th, tw  = tex_arr.shape[:2]

    color_sum   = np.zeros((len(vertices), 3), dtype=np.float64)
    color_count = np.zeros(len(vertices), dtype=np.int32)

    for fi in range(len(faces)):
        for vi in range(3):
            vidx   = faces[fi, vi]
            u, v   = face_uvs[fi, vi]
            px = int(np.clip(u * tw, 0, tw - 1))
            py = int(np.clip((1.0 - v) * th, 0, th - 1))
            color_sum[vidx]   += tex_arr[py, px]
            color_count[vidx] += 1

    mask = color_count == 0
    color_count[mask] = 1
    color_sum[mask]   = 192.0

    return (color_sum / color_count[:, np.newaxis]).astype(np.float32) / 255.0

# ── Matrices ──────────────────────────────────────────────────────────────────
def perspective(fov_deg, near, far):
    f  = 1.0 / np.tan(np.radians(fov_deg) / 2.0)
    nf = 1.0 / (near - far)
    return np.array([
        [f,  0,  0,                  0],
        [0,  f,  0,                  0],
        [0,  0,  (far + near) * nf,  2 * far * near * nf],
        [0,  0,  -1,                 0]
    ], dtype=np.float32)

def look_at(eye, target, up):
    f = target - eye;  f /= np.linalg.norm(f)
    r = np.cross(f, up); r /= (np.linalg.norm(r) + 1e-8)
    u = np.cross(r, f)
    return np.array([
        [ r[0],  r[1],  r[2], -np.dot(r, eye)],
        [ u[0],  u[1],  u[2], -np.dot(u, eye)],
        [-f[0], -f[1], -f[2],  np.dot(f, eye)],
        [    0,      0,     0,              1 ]
    ], dtype=np.float32)

# ── Preparar buffers para GPU ──────────────────────────────────────────────────────
def prepare_buffers(ctx, vertices, normals, faces, vertex_colors):
    centroid = vertices.mean(axis=0)
    verts    = (vertices - centroid).astype(np.float32)
    verts   *= 1.0 / np.abs(verts).max()

    norms = normals.astype(np.float32).copy()
    lens  = np.linalg.norm(norms, axis=1, keepdims=True)
    lens[lens == 0] = 1.0
    norms /= lens

    interleaved = np.hstack([verts, vertex_colors.astype(np.float32), norms])
    vbo = ctx.buffer(interleaved.astype(np.float32).tobytes())
    ibo = ctx.buffer(faces.astype(np.uint32).tobytes())
    return vbo, ibo

# ── Renderizar un angulo ──────────────────────────────────────────────────────
def render_view(ctx, fbo, prog, vao, azimuth_deg, elevation_deg, size=IMG_SIZE):
    az, el = np.radians(azimuth_deg), np.radians(elevation_deg)
    dist   = 2.0
    eye    = np.array([dist*np.cos(el)*np.sin(az), dist*np.sin(el), dist*np.cos(el)*np.cos(az)], dtype=np.float32)
    target = np.zeros(3, dtype=np.float32)
    up     = np.array([0,1,0], dtype=np.float32) if abs(elevation_deg) <= 80 else np.array([1,0,0], dtype=np.float32)

    model = np.eye(4, dtype=np.float32)
    mvp   = perspective(45.0, 0.1, 20.0) @ look_at(eye, target, up) @ model
    light = np.array([1.0, 1.5, 2.0], dtype=np.float32)
    light /= np.linalg.norm(light)

    fbo.use()
    ctx.clear(0.0, 0.0, 0.0, 0.0)
    ctx.enable(moderngl.DEPTH_TEST)
    ctx.disable(moderngl.CULL_FACE)

    prog['mvp'].write(mvp.T.astype(np.float32).tobytes())
    prog['model'].write(model.T.astype(np.float32).tobytes())
    prog['light_dir'].write(light.tobytes())
    prog['cam_pos'].write(eye.tobytes())
    vao.render(moderngl.TRIANGLES)

    raw = fbo.color_attachments[0].read()
    img = np.frombuffer(raw, dtype=np.uint8).reshape(size, size, 4)
    return np.flipud(img).copy()

# ── Bounding box YOLO ─────────────────────────────────────────────────────────
def compute_yolo_bbox(rgba, margin=BBOX_MARGIN):
    rgb  = rgba[:,:,:3].astype(np.float32)
    luma = 0.299*rgb[:,:,0] + 0.587*rgb[:,:,1] + 0.114*rgb[:,:,2]
    mask = luma > 8.0
    rows, cols = np.any(mask, axis=1), np.any(mask, axis=0)
    if not rows.any():
        return None
    rmin, rmax = np.where(rows)[0][[0,-1]]
    cmin, cmax = np.where(cols)[0][[0,-1]]
    h, w = rgba.shape[:2]
    rmin = max(0, rmin - int((rmax-rmin)*margin))
    rmax = min(h-1, rmax + int((rmax-rmin)*margin))
    cmin = max(0, cmin - int((cmax-cmin)*margin))
    cmax = min(w-1, cmax + int((cmax-cmin)*margin))
    bw, bh = (cmax-cmin)/w, (rmax-rmin)/h
    if bw < 0.05 or bh < 0.05:
        return None
    return ((cmin+cmax)/2/w, (rmin+rmax)/2/h, bw, bh)

# ── Compositar sobre fondo ────────────────────────────────────────────────────
def composite_on_background(rgba, bg_color):
    rgb   = rgba[:,:,:3].astype(np.float32)
    bg    = np.full((IMG_SIZE, IMG_SIZE, 3), bg_color, dtype=np.float32)
    luma  = 0.299*rgb[:,:,0] + 0.587*rgb[:,:,1] + 0.114*rgb[:,:,2]
    alpha = np.clip(luma / 8.0, 0.0, 1.0)[:,:,np.newaxis]
    return (rgb * alpha + bg * (1.0 - alpha)).astype(np.uint8)

# ── Augmentation x8 ──────────────────────────────────────────────────────────
def augment_image(img: Image.Image, idx: int) -> Image.Image:
    if idx == 0:
        # Original sin cambios
        return img
    elif idx == 1:
        # Brillo aleatorio
        return ImageEnhance.Brightness(img).enhance(np.random.uniform(0.7, 1.3))
    elif idx == 2:
        # Contraste aleatorio
        return ImageEnhance.Contrast(img).enhance(np.random.uniform(0.8, 1.4))
    elif idx == 3:
        # Blur gaussiano leve
        return img.filter(ImageFilter.GaussianBlur(radius=np.random.uniform(0.5, 1.5)))
    elif idx == 4:
        # Ruido gaussiano
        arr = np.array(img).astype(np.float32)
        return Image.fromarray(np.clip(arr + np.random.normal(0, 8, arr.shape), 0, 255).astype(np.uint8))
    elif idx == 5:
        # Flip horizontal con bbox ajustado en el caller
        return img.transpose(Image.FLIP_LEFT_RIGHT)
    elif idx == 6:
        # Rotacion leve -8 a +8 grados
        angle = np.random.uniform(-8, 8)
        return img.rotate(angle, resample=Image.BILINEAR, fillcolor=(0, 0, 0))
    elif idx == 7:
        # HSV shift: matiz + saturacion
        arr  = np.array(img.convert('HSV'), dtype=np.float32)
        arr[:,:,0] = (arr[:,:,0] + np.random.uniform(-15, 15)) % 256
        arr[:,:,1] = np.clip(arr[:,:,1] * np.random.uniform(0.8, 1.2), 0, 255)
        return Image.fromarray(arr.astype(np.uint8), mode='HSV').convert('RGB')
    return img

def adjust_bbox_for_flip(bbox):
    """Ajusta x_center para flip horizontal"""
    x_center, y_center, bw, bh = bbox
    return (1.0 - x_center, y_center, bw, bh)

# ── Guardar imagen + label en cada split ──────────────────────────────────
def save_sample(output_path, split, filename, img, bbox, class_id):
    img_dir   = output_path / split / 'images'
    label_dir = output_path / split / 'labels'
    img_dir.mkdir(parents=True, exist_ok=True)
    label_dir.mkdir(parents=True, exist_ok=True)
    img.save(img_dir / f"{filename}.jpg", quality=95)
    with open(label_dir / f"{filename}.txt", 'w') as f:
        f.write(f"{class_id} {bbox[0]:.6f} {bbox[1]:.6f} {bbox[2]:.6f} {bbox[3]:.6f}\n")

# ── Pipeline principal ────────────────────────────────────────────────────────
def generate_dataset(ply_path, component_name, class_id, output_dir,
                     n_angles=N_ANGLES, n_elevations=N_ELEVATIONS, n_augmented=N_AUGMENTED):

    output_path = Path(output_dir)
    
    # Informe, debug fallos primeros códigos
    total_renders = n_angles * n_elevations
    total_imgs    = total_renders * len(BG_COLORS) * n_augmented
    print(f"\n{'#'*40}")
    print(f"Componente: {component_name}")
    print(f"Class ID: {class_id}")
    print(f"Renders: {n_angles} angulos x {n_elevations} elevaciones = {total_renders}")
    print(f"Por render: {len(BG_COLORS)} fondos x {n_augmented} aug = {len(BG_COLORS)*n_augmented}")
    print(f"Total imgs: ~{total_imgs}")
    print(f"Split: {int(SPLIT_TRAIN*100)}/{int(SPLIT_VAL*100)}/{int((1-SPLIT_TRAIN-SPLIT_VAL)*100)}")
    print(f"{'#'*40}")

    # 1. Parsear PLY
    print(f"Parseando PLY...")
    vertices, normals, faces, face_uvs, tex_name = parse_ply(ply_path)

    # 2. Cargar textura
    ply_dir  = Path(ply_path).parent
    tex_path = ply_dir / (tex_name if tex_name else (Path(ply_path).stem + '.png'))
    if not tex_path.exists():
        pngs = list(ply_dir.glob('*.png'))
        tex_path = pngs[0] if pngs else None

    if tex_path and tex_path.exists():
        print(f"Cargando textura: {tex_path.name} ...", end=' ', flush=True)
        texture = Image.open(tex_path).convert('RGB')
        print(texture.size)
    else:
        print(f"Sin textura se usará gris base")
        texture = None

    # 3. Baking UV -> vertex colors
    if texture:
        print(f"Baking UV -> vertex colors (~30s)...")
        vertex_colors = bake_vertex_colors(vertices, faces, face_uvs, texture)
        print(f"Baking completado")
    else:
        vertex_colors = np.full((len(vertices), 3), 0.75, dtype=np.float32)

    # 4. OpenGL
    print(f"Iniciando contexto OpenGL...")
    ctx  = moderngl.create_standalone_context()
    fbo  = ctx.framebuffer(
        color_attachments=[ctx.texture((IMG_SIZE, IMG_SIZE), 4)],
        depth_attachment=ctx.depth_renderbuffer((IMG_SIZE, IMG_SIZE))
    )
    prog = ctx.program(vertex_shader=VERTEX_SHADER, fragment_shader=FRAGMENT_SHADER)
    vbo, ibo = prepare_buffers(ctx, vertices, normals, faces, vertex_colors)
    vao = ctx.vertex_array(prog, [(vbo, '3f 3f 3f', 'in_position', 'in_color', 'in_normal')], ibo)
    print(f"OpenGL listo")

    # 5. Renderizado + split aleatorio
    elevations  = [-15, 15, 45][:n_elevations]
    azimuths    = np.linspace(0, 360, n_angles, endpoint=False)
    img_count   = {'train': 0, 'val': 0, 'test': 0}
    skipped     = 0
    debug_saved = False

    all_samples = []  # acumular para shuffle antes del split

    pbar = tqdm(total=total_renders, desc="  Renderizando")

    for elevation in elevations:
        for azimuth in azimuths:
            rgba = render_view(ctx, fbo, prog, vao, azimuth, elevation)

            if not debug_saved:
                debug_dir = output_path / 'train' / 'images'
                debug_dir.mkdir(parents=True, exist_ok=True)
                Image.fromarray(rgba).save(debug_dir / 'DEBUG_first_render.png')
                luma_max = (0.299*rgba[:,:,0].astype(float)
                          + 0.587*rgba[:,:,1].astype(float)
                          + 0.114*rgba[:,:,2].astype(float)).max()
                print(f"\n  DEBUG: rgb_max={rgba[:,:,:3].max()}  luma_max={luma_max:.1f}")
                debug_saved = True

            bbox = compute_yolo_bbox(rgba)
            if bbox is None:
                skipped += 1
                pbar.update(1)
                continue

            for bg_color in BG_COLORS:
                img_rgb = composite_on_background(rgba, bg_color)
                pil_img = Image.fromarray(img_rgb)
                for aug_idx in range(n_augmented):
                    aug_img  = augment_image(pil_img, aug_idx)
                    aug_bbox = adjust_bbox_for_flip(bbox) if aug_idx == 5 else bbox
                    all_samples.append((aug_img, aug_bbox))

            pbar.update(1)

    pbar.close()
    vao.release(); vbo.release(); ibo.release(); ctx.release()

    # 6. Shuffle y split
    print(f"Distribuyendo en train/val/test...")
    random.shuffle(all_samples)
    n      = len(all_samples)
    n_train = int(n * SPLIT_TRAIN)
    n_val   = int(n * SPLIT_VAL)

    splits = (
        [('train', s) for s in all_samples[:n_train]] +
        [('val',   s) for s in all_samples[n_train:n_train+n_val]] +
        [('test',  s) for s in all_samples[n_train+n_val:]]
    )

    for i, (split, (img, bbox)) in enumerate(splits):
        filename = f"{component_name}_{i:05d}"
        save_sample(output_path, split, filename, img, bbox, class_id)
        img_count[split] += 1

    print(f"\nImagenes generadas:")
    print(f"train: {img_count['train']:,}")
    print(f"val: {img_count['val']:,}")
    print(f"test: {img_count['test']:,}")
    print(f"total: {sum(img_count.values()):,}")
    print(f"Angulos descartados: {skipped}")
    print(f"Salida: {output_path}")
    return sum(img_count.values())

# ── Generar dataset.yaml ──────────────────────────────────────────────────────
def generate_yaml(output_dir, classes):
    abs_path = str(Path(output_dir).resolve())
    yaml_content = f"""# AR-IA Dataset - Peugeot 5008 Allure 2012 - 1.6 HDi 112cv
# Generado automaticamente desde escaneos CR-Scan Ferret Pro

path: {abs_path}
train: train/images
val:   val/images
test:  test/images

nc: {len(classes)}
names: {json.dumps(classes, ensure_ascii=False)}
"""
    yaml_path = Path(output_dir) / 'dataset.yaml'
    with open(yaml_path, 'w', encoding='utf-8') as f:
        f.write(yaml_content)
    print(f"dataset.yaml generado: {yaml_path}")

# ── CLI ───────────────────────────────────────────────────────────────────────
def main():
    parser = argparse.ArgumentParser(description='AR-IA Dataset Generator')
    parser.add_argument('--ply',        required=True)
    parser.add_argument('--name',       required=True)
    parser.add_argument('--class_id',   type=int, required=True)
    parser.add_argument('--output',     default='../dataset')
    parser.add_argument('--angles',     type=int, default=N_ANGLES)
    parser.add_argument('--elevations', type=int, default=N_ELEVATIONS)
    parser.add_argument('--augmented',  type=int, default=N_AUGMENTED)
    args = parser.parse_args()
    generate_dataset(
        ply_path=args.ply, component_name=args.name, class_id=args.class_id,
        output_dir=args.output, n_angles=args.angles,
        n_elevations=args.elevations, n_augmented=args.augmented
    )

if __name__ == '__main__':
    main()