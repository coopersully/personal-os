"""Render both crops of every keyed pose from the open Blender master."""

from pathlib import Path

import bpy

scene = bpy.context.scene
gallery = Path(bpy.data.filepath).parent
portraits = gallery.parents[3] / "apps/web/public/brand/agents"
portraits.mkdir(parents=True, exist_ok=True)
full_camera = bpy.data.objects["Portrait • three-quarter"]
avatar_camera = bpy.data.objects["Avatar • square crop"]

for marker in sorted(scene.timeline_markers, key=lambda marker: marker.frame):
    scene.frame_set(marker.frame)
    slug = marker.name.lower()
    full_name = "lay-figure" if slug == "listen" else f"lay-figure-{slug}"
    for camera, width, height, path in (
        (full_camera, 768, 1000, gallery / f"{full_name}.png"),
        (avatar_camera, 384, 384, portraits / f"portrait-{slug}.png"),
    ):
        scene.camera = camera
        scene.render.resolution_x = width
        scene.render.resolution_y = height
        scene.render.resolution_percentage = 100
        scene.render.filepath = str(path)
        bpy.ops.render.render(write_still=True)
