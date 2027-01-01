# App Icons

The PWA icons are rendered from `icon-base.svg`. The white margin keeps the mark inside the maskable safe area.

```sh
rsvg-convert -w 192 -h 192 icon-base.svg -o icon-192.png
rsvg-convert -w 512 -h 512 icon-base.svg -o icon-512.png
cp icon-512.png maskable-icon-512.png
```

`remixicon.css` and `remixicon.woff2` are Remix Icon v4.2.0, released under
the Apache License 2.0. Source: https://github.com/Remix-Design/RemixIcon
