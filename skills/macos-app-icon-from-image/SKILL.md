---
name: macos-app-icon-from-image
description: Make a clean macOS app/Dock icon from a logo image and install it on a local .app bundle (e.g. ~/Applications/Herdr.app).
---

# App icon from an image

1. Prepare: crop to the artwork's alpha bounding box, trim cutout fringe, apply a rounded-rect mask
   (22.5% corner radius), and place it at 824px on a 1024×1024 transparent canvas (Apple's margins).
2. Iconset: `sips` to 16, 32, 128, 256, 512 at @1x and @2x into `Icon.iconset/`, then
   `iconutil -c icns Icon.iconset`.
3. Install: copy into `<App>.app/Contents/Resources/` under the name in `CFBundleIconFile`, then
   `codesign --force --sign - <App>.app`, `touch <App>.app`,
   `/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f <App>.app`.
4. Refresh: ask before quitting the app; quit it by bundle id, `killall Dock`, reopen, and confirm the
   running process path is the bundle you changed.
