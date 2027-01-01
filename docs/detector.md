# Rep counter checks

## Replaying a recording

Run `npm run build` and install the Chromium version used by Playwright. The command below uses the built worker, the same calibration defaults as a fresh installation and the counter implementation in the working tree. Rebuild after edits. It reads a video from disk, with all browser requests handled locally. No camera, training log or running server is required.

```sh
npx playwright install chromium
npm run check:recording -- swing /path/to/recording.webm 20
```

Choose `swing` or `lockout`. Chromium must be able to seek in the video. A WebM recording with a finite duration works well. Sampling is at 10 or 20 Hz of video time. Inference finishes before the next seek, so this check measures recognition at a fixed cadence. It reports empty poses, worker processing times and the timestamp of every count. It keeps the selected mode fixed throughout the recording.

Pass sorted expected timestamps as the last argument to check both the total and the timing. Each match must be within 0.5 seconds of the corresponding reference. An empty string expects zero counts. Review the timestamps if a camera angle or the editing cuts make an event ambiguous.

## Reference runs

The following public demonstrations by Taco Fleur were used during development. The recordings stay outside the repository. The checks used 640-pixel-wide video, Chromium 161 on Linux, MoveNet Lightning v4 and WASM. The timestamps below are approximate manual marks at the rise or overhead hold. These clips informed the algorithm, so the results do not estimate accuracy on unseen workouts.

| Recording | Reference events | At 10 Hz | At 20 Hz |
| --- | ---: | ---: | ---: |
| [Conventional swings](https://commons.wikimedia.org/wiki/File:Kettlebell_Swings_AKA_Conventional_Swings.webm) | 10 | 10 | 10 |
| [Hip hinge swings](https://commons.wikimedia.org/wiki/File:Kettlebell_Swing_Hip_Hinge_Style.webm) | 32 | 32 | 32 |
| [Full snatch](https://commons.wikimedia.org/wiki/File:Kettlebell_Full_Snatch.webm) | 6 | 6 | 6 |
| [Snatch](https://commons.wikimedia.org/wiki/File:Kettlebell_Snatch.webm) | 10 | 10 | 10 |

The earlier detector had counted 29 of the 32 hip hinge swings at both rates. In the full snatch example the earlier total of six concealed five counts made during the backswing. Reviewing the event times exposed the problem.

The hip hinge clip includes different viewing angles and slow motion. The last clip starts with an overhead hold, which counts once. It contains nine further lockouts. Both swing clips also ran in Lockout mode at 10 Hz with zero counts. The reference commands assume the files have their original names and timing.

```sh
for fps in 10 20
do
  npm run check:recording -- swing "Kettlebell_Swings_AKA_Conventional_Swings.webm" "$fps" 4.6,6.3,7.9,9.5,11.1,12.7,14.4,16,17.5,19.2
  npm run check:recording -- swing "Kettlebell_Swing_Hip_Hinge_Style.webm" "$fps" 0.6,2,3.5,5,6.5,8,9.5,11,12.4,13.9,15.4,16.8,18.2,19.7,21.1,22.6,24,25.4,27.2,28.7,30.1,31.5,32.9,34.3,36.1,39.3,42.6,45.8,49,52,55.8,59
  npm run check:recording -- lockout "Kettlebell_Full_Snatch.webm" "$fps" 1.9,7.6,13.3,19.1,24.8,30.6
  npm run check:recording -- lockout "Kettlebell_Snatch.webm" "$fps" 0.3,3.1,6.6,12.7,18.9,23.7,27,30.9,33.9,37.5
done
```

## Real-time playback

I also fed the clips into the Counter page through a 30 Hz canvas stream in Chromium, with gestures enabled. This exercises the live scheduler, the single frame slot and the count shown on screen. The two swing examples produced 10 and 32 counts and the full snatch produced six. The distant portion of the last clip was less consistent. During development some passes counted eight or nine of the ten holds. After adding a three-sample check for noisy height measurements, the last three passes each counted ten. The checks used recorded video and a simulated camera.

## Operating limits

Use a stationary camera with the full movement in frame, including space above the head. Face the camera when possible. In profile, the model can assign both wrist points to the free arm. With a clear image from a low position, the worker can confirm an overhead hold by comparing a 160-pixel-wide image with that reference. It requires a stable background, narrow shoulder projection, nearby wrist estimates, an upright body and at least 250 ms of evidence. A camera move, a passing object, low contrast or short holds can still cause errors. The comparison is skipped when canvas readback is unavailable. The regular wrist detector stays active.

## Synthetic camera profile

On the same Linux machine with Node 24 and Chromium 161.0.8219.4, the 60-second profile measured the following timings. The round trip runs from posting a bitmap to receiving the result. It excludes camera acquisition and hold confirmation.

| Measurement | Before detector changes | First run after changes | Repeat |
| --- | ---: | ---: | ---: |
| Worker processing, p95 | 80.0 ms | 23.5 ms | 20.3 ms |
| Round trip, p95 | 80.3 ms | 23.9 ms | 20.6 ms |
| Maximum frames in flight | 1 | 1 | 1 |
| Worker errors | 0 | 0 | 0 |

With other video checks running concurrently, further runs returned 23.3 ms and 30.5 ms at p95 for the round trip, with up to one frame in flight.

The optional `npm run profile:counter` measures live processing with a synthetic camera. This checks scheduling and the one-frame limit under load. It cannot measure battery drain, thermal throttling or counting accuracy on a phone. See [the device checks](mobile-refinement.md#remaining-physical-device-acceptance).

[MoveNet SinglePose Lightning v4](https://www.kaggle.com/models/google/movenet/tfJs/singlepose-lightning/4) is distributed under [Apache 2.0](../static/models/movenet-lightning-v4/LICENSE.txt). The graph and both weight files load on demand from the application origin.
