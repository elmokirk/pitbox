# README launch media

The 90-second Pitbox v7 film shows two agents working from different copies of one Skill. [pitbox-hero.json](pitbox-hero.json) records the source and delivery file hashes and sizes.

- [pitbox-hero.mp4](pitbox-hero.mp4) contains all 2,700 frames at 30 fps in 1280 × 720 H.264. The stereo AAC track is copied from the original.
- [pitbox-hero-poster.png](pitbox-hero-poster.png) uses the artwork from the opening frame, scaled to 1280 × 720 from the original PNG.

## Reproduce and verify

Use the approved master and cover artwork. Verify the master against the source SHA-256 in the manifest. With FFmpeg 8.1.2, run the following from this directory after adjusting the two input paths.

```bash
ffmpeg -i /path/to/pitbox-launch-v7-16x9.mp4 -map 0:v:0 -map 0:a:0 -vf 'scale=1280:720:flags=lanczos' -c:v libx264 -preset slow -crf 22 -pix_fmt yuv420p -g 60 -fps_mode passthrough -c:a copy -movflags +faststart -map_metadata -1 pitbox-hero.mp4
ffmpeg -i /path/to/pitbox-launch-v7-16x9-poster.png -vf 'scale=1280:720:flags=lanczos' -frames:v 1 pitbox-hero-poster.png
ffprobe -v error -count_frames -show_streams -show_format -of json pitbox-hero.mp4
```

Check the first and last frames, duration, audio and aspect ratio. Run `npm test -- tests/readme-launch.test.mjs` to verify the delivery hashes and file sizes. Encoder builds can produce different bytes.

The [README](../../README.md) links the poster to the MP4. A GitHub attachment upload is a separate manual publication step; see the [release checklist](../site/how-to/release-to-npm.md). After publishing, drag `pitbox-hero.mp4` into the GitHub web editor and replace the README's poster image link with the resulting user-attachments URL on its own line for an inline player.
