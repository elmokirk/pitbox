# README launch media

The selected release film is **`pitbox-launch-v6-16x9.mp4`**, preserved unchanged by its owner. The original is not included in this repository. [pitbox-hero.json](pitbox-hero.json) records its filename, SHA-256 and byte length, together with the identities of the two delivery assets here.

- [pitbox-hero.mp4](pitbox-hero.mp4) is a compressed delivery derivative of v6, replacing the previous v7 derivative. It retains all 2,721 frames at 30 fps, the full 90.7-second timing and the complete 16:9 composition. Only encoding and resolution change: H.264, 1280 × 720, under 10,000,000 bytes. The original has no audio, and neither does the derivative. There are no cuts, crops, overlays, speed changes or creative re-rendering.
- [pitbox-hero-poster.png](pitbox-hero-poster.png) is frame 120 (4 seconds, zero-based) decoded from that delivery file, at its full 1280 × 720 resolution.

## Reproduce and verify

Use a local copy of the selected original. Verify its SHA-256 against `source.sha256` in the manifest first; do not overwrite it. With FFmpeg 8.1.2, run these commands from this directory, substituting the source path:

```bash
ffmpeg -i /path/to/pitbox-launch-v6-16x9.mp4 -map 0:v:0 -map '0:a?' -vf 'scale=1280:720:flags=lanczos' -c:v libx264 -preset slow -crf 22 -pix_fmt yuv420p -fps_mode passthrough -c:a copy -movflags +faststart -map_metadata -1 pitbox-hero.mp4
ffmpeg -i pitbox-hero.mp4 -vf 'select=eq(n\,120)' -frames:v 1 pitbox-hero-poster.png
ffprobe -v error -count_frames -show_streams -show_format -of json pitbox-hero.mp4
```

Check 2,721 decoded frames, `30/1` frame rate, 90.7 seconds, 1280 × 720 and no audio stream. Compare source and delivery at the same frame numbers, including the opening and final frame, to verify composition and timing. Recheck the original hash afterward. Encoder builds can produce different bytes; verify committed delivery hashes with `npm test -- tests/readme-launch.test.mjs`. A replacement needs fresh probes, frame inspection and a reviewed manifest update.

The [README](../../README.md) links the poster to the MP4. A GitHub attachment upload is a separate manual publication step; see the [release checklist](../site/how-to/release-to-npm.md). After publishing, drag `pitbox-hero.mp4` into the GitHub web editor and replace the README's poster image link with the resulting user-attachments URL on its own line for an inline player.
