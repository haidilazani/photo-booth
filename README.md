# Photo Booth

Desktop photo booth app (Electron). Works offline: fonts and libraries are bundled.

## Run
Open `dist/Photo Booth-darwin-arm64/Photo Booth.app` (or copy it to Applications).
The first launch asks for camera access. Saved strips go to your Downloads folder.

## Rebuild after editing the code
```
npm install      # first time only
npm run build    # writes dist/Photo Booth-darwin-arm64/Photo Booth.app
npm start        # optional: run from source without building
```
Source files: `index.html`, `style.css`, `app.js` (the booth), `main.js` (the desktop window).
