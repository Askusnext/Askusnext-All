# Insurance site: video and photo assets

The insurance home page (`apps/insurance-web`) is built like the Nalam site: a full-screen hero film, then photo cards.
The code is finished and waits for these files. Until a file exists the page shows a clean gradient fallback, so
nothing looks broken. Drop the files in, refresh, and they appear.

Make them with any AI video / image tool (Veo, Kling, Runway, Midjourney, Firefly and similar).
Rules for every prompt: **no text, no logos, no readable number plates, no real brands, no real people's likeness**.

## Files and where they go

| File | Size | Used for |
|---|---|---|
| `public/videos/hero.mp4` | 1920x1080, 6-10 s, silent, loops, under 8 MB | Hero background (desktop) |
| `public/videos/hero-m.mp4` | 960x540 (or 720x1280 portrait), under 3 MB | Hero background (phones, optional) |
| `public/videos/hero-poster.webp` | 1920x1080, under 150 KB | First paint before the video |
| `public/img/photos/car.webp` | 1200x900 | Car Insurance card |
| `public/img/photos/bike.webp` | 1200x900 | Bike Insurance card |
| `public/img/photos/auto.webp` | 1200x900 | Auto Insurance card |
| `public/img/photos/commercial.webp` | 1200x900 | Commercial Vehicle card |
| `public/img/photos/health.webp` | 1200x900 | Health Insurance card |
| `public/img/photos/term.webp` | 1200x900 | Term Insurance card |
| `public/img/photos/claim-file.webp` | 900x700 | "File a new claim" card |
| `public/img/photos/claim-track.webp` | 900x700 | "Track a claim" card |
| `public/img/photos/shortlist.webp` | 900x800 | "Your shortlist" section |
| `public/img/photos/help.webp` | 600x600 | "Have a question?" section |

## Prompts

**Hero film** (video, 16:9, 8 seconds, slow camera, loop-friendly, dark enough for white text on top)
> Cinematic slow push-in at golden hour: an Indian family of four loading a modern white SUV outside their home on a
> quiet tree-lined street, warm sunlight, soft lens flare, shallow depth of field, shot on 35mm film, calm and
> reassuring mood, gentle natural motion, no text, no logos, no readable number plates.

**car.webp**
> Photorealistic: a white hatchback parked on a rain-washed city street at dusk, soft street-light reflections,
> shallow depth of field, premium editorial photography, 4:3, no text, no logos, no readable plates.

**bike.webp**
> Photorealistic: a young Indian rider on a commuter motorcycle stopped at a city junction in warm morning light,
> helmet on, soft bokeh background, editorial photography, 4:3, no text, no logos, no readable plates.

**auto.webp**
> Photorealistic: a yellow and black auto-rickshaw on a busy Indian street in soft afternoon light, driver smiling,
> shallow depth of field, editorial photography, 4:3, no text, no logos, no readable plates.

**commercial.webp**
> Photorealistic: a goods truck on a highway at sunrise with long golden light, motion in the road, dramatic sky,
> editorial photography, 4:3, no text, no logos, no readable plates.

**health.webp**
> Photorealistic: a doctor and an elderly Indian patient talking warmly in a bright modern clinic, natural window
> light, shallow depth of field, reassuring mood, editorial photography, 4:3, no text, no logos.

**term.webp**
> Photorealistic: an Indian family on a sofa at home laughing together in warm evening light, candid feel, shallow
> depth of field, editorial photography, 4:3, no text, no logos.

**claim-file.webp**
> Photorealistic: close-up of hands filling a form on a desk next to a laptop and a mug, soft window light, shallow
> depth of field, calm and organised mood, 9:7, no readable text, no logos.

**claim-track.webp**
> Photorealistic: a person checking progress on a smartphone at a cafe table, screen glow on their hands, shallow
> depth of field, 9:7, screen content blurred, no readable text, no logos.

**shortlist.webp**
> Photorealistic: hand holding a smartphone with a blurred app on screen, bright modern living room behind, soft
> daylight, 9:8, no readable text, no logos.

**help.webp**
> Photorealistic: friendly Indian customer-support agent with a headset smiling at a bright desk, shallow depth of
> field, 1:1, no readable text, no logos.

## Encoding (needs ffmpeg and sharp / cwebp)

```powershell
# hero film, desktop
ffmpeg -i master.mp4 -an -vf "scale=1920:-2,fps=30" -c:v libx264 -crf 26 -preset slow -movflags +faststart hero.mp4
# hero film, phones
ffmpeg -i master.mp4 -an -vf "scale=960:-2,fps=30" -c:v libx264 -crf 28 -preset slow -movflags +faststart hero-m.mp4
# poster from the first frame
ffmpeg -i master.mp4 -frames:v 1 -vf scale=1920:-2 poster.png
cwebp -q 78 poster.png -o hero-poster.webp
# photos
cwebp -q 80 -resize 1200 900 car.png -o car.webp
```

## Notes
- The hero video starts loading immediately; it fades in over the poster once it can play.
- Visitors who prefer reduced motion, or have data saver on, only see the poster.
- If `hero-m.mp4` is missing, phones use `hero.mp4`.
- Make sure you have the right to use each generated file commercially (check the tool's licence).
