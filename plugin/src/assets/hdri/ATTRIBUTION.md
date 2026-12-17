# Bundled HDRI lighting asset

- File: `kloppenheim_02_1k.hdr`
- Format: Radiance RGBE (`.hdr`), 1024×512 equirectangular (1k)
- Asset id: `kloppenheim_02`
- Source API: <https://api.polyhaven.com/files/kloppenheim_02>
- Download URL: <https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/kloppenheim_02_1k.hdr>
- Asset page: <https://polyhaven.com/a/kloppenheim_02>
- Provider: Poly Haven (<https://polyhaven.com>)
- License: CC0 1.0 Universal public domain dedication
  (<https://creativecommons.org/publicdomain/zero/1.0/>)

The 1k CC0 Radiance HDRI was downloaded from Poly Haven's public API during
implementation and committed to the repository. It is imported through Vite's
asset URL handling so the production build serves it from the plugin base path.
Runtime rendering never downloads lighting data from the network.
