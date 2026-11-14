'use strict';
// Packages the app into dist/Photo Booth-<platform>-<arch>/ (macOS: Photo Booth.app).
const { packager } = require('@electron/packager');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');

packager({
    dir: root,
    out: path.join(root, 'dist'),
    name: 'Photo Booth',
    appBundleId: 'com.personal.photobooth',
    platform: process.platform,
    arch: process.arch,
    overwrite: true,
    prune: true,
    icon: path.join(root, 'assets', 'icon'),
    ignore: [
        /^\/(dist|_backup_v1|graphify-out|scripts|\.playwright-mcp)(\/|$)/,
        /^\/node_modules\/(?!$)/,
        /^\/package-lock\.json$/,
        /^\/\.git(\/|$)/,
    ],
    extendInfo: {
        NSCameraUsageDescription: 'The photo booth uses the camera to take your photos.',
        NSMicrophoneUsageDescription: 'Not used. Requested by the camera system.',
    },
})
    .then((paths) => {
        if (process.platform === 'darwin') {
            // Ad-hoc signature: required for Apple Silicon to launch the app and keep camera permission.
            for (const dir of paths) {
                const app = path.join(dir, 'Photo Booth.app');
                execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
            }
        }
        console.log('Built:', paths.join('\n'));
    })
    .catch((err) => {
        console.error(err);
        process.exit(1);
    });
