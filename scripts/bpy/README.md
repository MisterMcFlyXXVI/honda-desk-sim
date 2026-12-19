# Blender scripts (bpy)

Put Blender Python scripts here (run with `blender -b file.blend -P scripts/bpy/<script>.py`).

Planned:
- `export_car.py` - apply transforms, validate the GLB naming contract in `CLAUDE.md`
  (`BODY_*`, `WHEEL_SET_*/WHEEL_{FL,FR,RL,RR}`, `TRIM_*`, `MAT_Paint`), reject `.001` suffixes,
  export to `public/models/<year>-<model>-<trim>.glb` (glTF Y-up, meters, car faces +Z).
