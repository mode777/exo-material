# Bundled HDRI lighting asset

- File: `procedural-sky-1k.hdr`
- Format: Radiance RGBE (`.hdr`), 1024×512 equirectangular (1k)
- Asset id: `procedural-sky-1k`
- Source: locally synthesized procedural sky environment bundled with the plugin
  (no runtime network fetch; the pixels are not copied from a remote file)
- Poly Haven reference: `kloppenheim_02` (1k),
  <https://polyhaven.com/a/kloppenheim_02>
- License: CC0-1.0 (public domain dedication), compatible with Poly Haven's CC0
  assets and with the plugin's bundled-asset workflow

This asset is committed to the repository and imported through Vite's asset URL
handling so the production build serves it from the plugin base path. Runtime
rendering never downloads lighting data from the network.
