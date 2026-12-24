# Sunday lamp

Open `alcove.blend` in Blender 4.5. The scene uses metres. Home, Room, Desk and Window view are staging cameras for the reference angles. The oak enclosure, book, ticket, card and tumbler are scale guides. The city and fabric remain in the supplied artwork.

The `lamp` pivot sits on the sill. The separate `half-sun.glb` contains the unlit diffuser, retainer, base and felt. The browser loads only the transparent `public/hotel/opal.webp` render. No runtime 3D dependency is required.

## Rebuild

Run the following in this directory with Blender 4.5 on PATH. Save manual edits under a different name first. The script replaces the Blender file, GLB and WebP.

```sh
blender -b --factory-startup --python-exit-code 1 -P build_room.py
```

The model is original procedural geometry. The reference WebPs are derived from the four supplied Sunday PNGs. The lit state uses those images unchanged. The off state uses the unlit render and local CSS masks aligned in image coordinates. The SVG colour matrix reduces amber reflections using the blue channel. This estimates lost detail, so a faint rim may remain. The Window reflection is outside the narrow portrait crop.

The leather folder is drawn, not modelled: `python folder.py` (Pillow, NumPy) writes `folder.webp` and `folder-open.webp`, the same folder with its flap up and a sheet inside, to `public/hotel/`.

## Preview and rollback

From apps/web in PowerShell, with the local demo database available, run

```powershell
$env:PORTFOLIO_SLUG = "demo"
$env:NEXT_PUBLIC_SUNDAY_SHELL = "hotel"
pnpm dev --hostname 127.0.0.1 --port 3317
```

Open /home and select the lamp. Inspect /companies for the window reflection and /learn for the desk. Return Home and toggle again. The first-pass versions of hotel-scene.tsx and theme.css are in commit 2dbb3dd. Reverting only those two visual files removes the runtime dependency on opal.webp. Leave the shell flag unset for the original application.
