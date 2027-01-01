# Hero photography

Downloaded 2026-10-22. Local WebP derivatives resized to 1600px; muted saturation applied in CSS. No runtime requests to third-party image hosts.

- nature-sunset.webp: Sunset sky water, unknown photographer. CC0 1.0, as recorded at https://commons.wikimedia.org/wiki/File:Sunset_sky_water.jpg
- nature-shore.webp: Blue sunset with shoreline under clouds, Francesco Ungaro. CC0 1.0 (2017 Pexels upload; Commons license-reviewed), https://commons.wikimedia.org/wiki/File:Blue_sunset_with_shoreline_under_clouds.jpg
- nature-twilight.webp: Twilight, clouds and sea at sunset, Commander John Bortniak, NOAA Corps. U.S. federal government public domain, https://commons.wikimedia.org/wiki/File:Twilight,_clouds_and_sea_at_sunset_-_NOAA.jpg

CC0 dedication: https://creativecommons.org/publicdomain/zero/1.0/

## Supplied nature scenery · October 23, 2026

The current hero uses all nine images supplied by Cooper in `nature_scenes_9_4k.zip`.
They replace the earlier nature photographs. Sources are user-provided artwork; do not infer
an open-source or public-domain license. The original archive remains unchanged.

The supplied images contain white collage separators and slivers of adjacent panels along
the top/left edges. The web exports use the clean rectangle `(120, 64, 3712, 2088)` from each
3840 × 2160 source, preserving 16:9 proportions. No content was generated or retouched.
`cwebp -q 78 -m 6` produces 1920 × 1080 and 960 × 540 variants under `brand/scenery/`.
Together the nine large exports are 1,121,920 bytes and the small exports 488,238 bytes.
These assets belonged to the earlier animated landing hero.

## Landing photograph

`pottery.webp` is the brand kit’s “At the wheel” photograph by Quang Nguyen Vinh. [Original photograph on Pexels](https://www.pexels.com/photo/person-molding-pot-2156063/).

## Social card

`og.jpg` (1200 × 630) is a capture of the landing hero with its navigation and button hidden. Retake it from the running landing page when the hero changes.

## App screens

`screens/` holds the phone screens on the landing page, exported from the approved
app drawings of December 22 to 25, 2026 (Today at a glance, the workspace skies and the decision
stack). Names, places and amounts in them are invented. Each is 640 px wide, with the phone frame
drawn in CSS (`.device-screen` in `documents.css`). `finances-sky.webp` is the top of `finances.webp`,
used behind the live question. Replace them when the app's screens change.

`docs/` holds the pictures in the docs: captures of the web build of main `220a1835`, taken January 1, 2027
with Playwright from the seeded demo account (Alex Morgan). Everyone and every amount in them is invented.
Phone captures are 640 by 1391 and have no frame or status bar; `*-desktop.webp` are 1680 by 1050.
