# Operation Green Veil

A mobile-first, cinematic Three.js scene of a fictional Vietnam War-era army helicopter flying through jungle terrain.

## Files

- `index.html` — page structure and reliable loader
- `styles.css` — portrait-mobile interface and cinematic overlays
- `app.js` — all 3D scene, animation, controls, and audio logic

## Publish with GitHub Pages

1. Create a new GitHub repository.
2. Upload `index.html`, `styles.css`, and `app.js` to the repository root.
3. Open **Settings → Pages**.
4. Under **Build and deployment**, choose **Deploy from a branch**.
5. Select the `main` branch and `/ (root)`, then save.
6. Open the HTTPS site address shown by GitHub Pages.

Do not test by opening `index.html` directly from the iPhone Files app. JavaScript modules are intended to be served from an HTTP/HTTPS website.

## Controls

- Drag: look around
- Pinch or mouse wheel: zoom
- Camera: switch cinematic, chase, orbit, and cockpit-style shots
- Sound: enable synthesized rotor audio after a user tap
- Quality: cycle Auto, Battery, and Ultra
