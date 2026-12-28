<div align="center">

# Photo Booth

**A walk-up photo booth for your desktop. Pick a layout, strike a pose, keep the strip.**

<p>
  <img alt="Electron" src="https://img.shields.io/badge/Electron-2B2E3A?style=flat-square&logo=electron&logoColor=white">
  <img alt="JavaScript" src="https://img.shields.io/badge/JavaScript-B59B00?style=flat-square&logo=javascript&logoColor=white">
  <img alt="HTML" src="https://img.shields.io/badge/HTML-E34F26?style=flat-square&logo=html5&logoColor=white">
  <img alt="CSS" src="https://img.shields.io/badge/CSS-663399?style=flat-square&logo=css&logoColor=white">
</p>

<img src="docs/screenshots/start.jpg" alt="Photo Booth start screen with a camera lens and a Tap to start button" width="900">

</div>

It works offline, because the fonts and libraries are bundled.

## Features

- **11 layouts**, from the classic three-frame strip to a nine-photo sheet, all at 300 DPI
- **7 finishes**: Midnight, Editorial, Cherry, Y2K Gloss, Neon Grid, Acid and Film
- **5 filters**: Natural, B&W, Warm, Film grain and Vignette
- **Retake any frame** without starting over
- **Download, print or share** the finished strip
- **Event ready**: add a caption and date, set the countdown, and let it start over by itself when nobody is there
- **No camera?** Upload photos instead

<div align="center">
<img src="docs/screenshots/layouts.jpg" alt="Choosing a layout and a finish, with a live preview of the strip" width="820">
</div>

## Run it

```bash
npm install
npm start
```

The first launch asks for camera access. Saved strips go to your Downloads folder.

## Build the app

```bash
npm run build
```

This packages the app for the computer you are on. On an Apple Silicon Mac you get `dist/Photo Booth-darwin-arm64/Photo Booth.app`, which you can copy to Applications.

## Shortcuts

| Key | Action |
|---|---|
| `Space` | Start or capture |
| `R` | Retake |
| `Esc` | Stop |

## Code map

| File | What it does |
|---|---|
| `app.js` | The booth: camera, layouts, filters and printing |
| `index.html`, `style.css` | The screens |
| `main.js` | The desktop window and camera permission |
| `scripts/build.js` | Packaging |

---

<div align="center">

Built by **Aidil Azani** in Kuala Lumpur · [Portfolio](https://aidilazani.netlify.app) · [LinkedIn](https://linkedin.com/in/azuhaidilazani) · [More projects](https://github.com/haidilazani)

</div>
