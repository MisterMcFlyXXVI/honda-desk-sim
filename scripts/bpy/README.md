# Blender (bpy) asset pipeline

`bake_honda_fleet.py` builds every model in `public/models/` procedurally (no .blend files) and exports GLBs.

```bash
python3.13 -m venv .venv-bpy && .venv-bpy/bin/pip install -r scripts/bpy/requirements.txt
.venv-bpy/bin/python scripts/bpy/bake_honda_fleet.py --out public/models          # all assets
.venv-bpy/bin/python scripts/bpy/bake_honda_fleet.py --only crv_2027 wheel_18_black  # a subset
# or with a desktop Blender:  blender -b --python scripts/bpy/bake_honda_fleet.py -- --out public/models
```

What it does: lofts each body from per-model station profiles (wheel arches, hood crown, fender flares, greenhouse with
glass/pillar tagging), adds details (mirrors, roof rails, skid plates + recovery hooks, exhaust tips, badges), cleans
normals (merge, recalc, smooth shading with 38 degree sharp edges), bakes per-vertex ambient occlusion by ray casting
into `COLOR_0`, exports with the glTF exporter, then re-opens the GLB to assert the node/material naming contract,
normals and AO. See the "GLB assets and naming conventions" section of `CLAUDE.md`.

Proportions come from the real 2027 dimensions (length, width, height, wheelbase, ground clearance) in `SPECS`.
Edit those tables, re-bake, and look at the result with `npm run build && npm run preview` + `npm run shot`.
