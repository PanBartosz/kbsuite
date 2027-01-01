export type HrSample = { t: number; hr: number }

// Keep the time of the middle sample and the mean BPM, including a partial final bucket.
// FIT and TCX timestamps are absolute milliseconds, cached plots already use elapsed seconds.
export const sampleHeartRate = (samples: HrSample[], target = 200, startMs?: number): HrSample[] => {
  const size = Number.isFinite(target) && target > 0 ? Math.max(1, Math.ceil(samples.length / target)) : 1
  if (size === 1 && startMs === undefined) return samples
  const result: HrSample[] = []
  for (let i = 0; i < samples.length; i += size) {
    const end = Math.min(i + size, samples.length)
    let sum = 0
    for (let j = i; j < end; j++) sum += samples[j].hr
    const time = samples[Math.floor((i + end) / 2)].t
    result.push({
      t: startMs === undefined ? time : Math.round((time - startMs) / 1000),
      hr: size === 1 ? sum : Math.round(sum / (end - i))
    })
  }
  return result
}
