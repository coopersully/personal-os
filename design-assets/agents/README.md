# Walnut agent figures

The [walnut model](../../docs/design/brand-assets/agents/lay-figure.blend) contains the nine keyed poses, both cameras and the packed repeatable texture. To rebuild the nine full figures and nine shared app portraits, run this from the repository root.

```sh
blender -b docs/design/brand-assets/agents/lay-figure.blend --python-exit-code 1 -P design-assets/agents/render.py
```

## Original beech material study

[Material and proportion study](material-study.webp), generated using the built-in image generator. The editable [Blender scene](../../docs/design/brand-assets/agents/lay-figure.blend) supplies the repeatable production render. [Placement rules](../../docs/design/brand-kit.md#agent-figures) cover the full figure and compact portraits.

## Generation prompt

Single freestanding artist’s articulated wooden lay figure, a precise contemporary 3D product render for an independent design studio. Full body, slim adult drawing-model proportions, smooth blank oval head, tapered ribcage, spherical shoulder and elbow joints, rounded pelvis, long turned limbs and simple paddle hands. Pale lightly oiled beech, subtle fine wood grain, matte finish. Quiet asymmetric resting pose: weight over one leg, opposite foot a little forward, one elbow slightly bent, both hands low. Three-quarter front view, orthographic lens, soft broad daylight from upper left with gentle self-shadow. Isolate the entire figure on real transparent alpha, modest tight margins, centered with feet fully visible. No ground plane, stand, rod, props, clothes, facial features, writing, logo or surrounding shadows.
