# Sedra brand assets

| File | Use |
| --- | --- |
| `sedra-icon-final.png` (1254×1254) | **Final icon artwork** (approved): rounded tile with shadow. Use on the website, App Store marketing images, social, docs, presentations. |
| `sedra-icon-final-512.png` | Smaller copy of the final icon artwork |
| `sedra-icon-transparent.png` (963×987) and `-512` | Final icon tile cut out on a **transparent** background (no white margin, no baked shadow); use on web pages, especially dark backgrounds. Add a CSS `drop-shadow` if needed. |
| `sedra-appicon-1024.png` (1024×1024, opaque, full-bleed) | **Xcode AppIcon / App Store icon.** iOS applies its own rounded mask, so the app icon must not include baked corners or shadows. |
| `sedra-logo.png` (1254×1254) | Logo mark: black sidr tree on white |
| `sedra-logo-512.png`, `sedra-logo-180.png` | Smaller logo copies (180 px for favicon / apple-touch-icon) |

Public URLs (Cloudflare R2 via the media Worker, cached):
- https://media.sedra.one/media/brand/sedra-icon-final.png
- https://media.sedra.one/media/brand/sedra-icon-transparent-512.png
- https://media.sedra.one/media/brand/sedra-appicon-1024.png
- https://media.sedra.one/media/brand/sedra-logo.png (also `-512`, `-180`)

The mark is a sidr tree (inspiration for the name). Official Arabic brand spelling: **سيدرا**. Still to produce: a white version for dark backgrounds and a transparent SVG master.
