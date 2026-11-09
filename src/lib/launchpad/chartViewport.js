function timeAt(times, index, seconds) {
  const last = times.length - 1
  if (index <= 0) return times[0] + index * seconds
  if (index >= last) return times[last] + (index - last) * seconds
  const left = Math.floor(index)
  return times[left] + (times[left + 1] - times[left]) * (index - left)
}

function indexAt(times, time, seconds) {
  const last = times.length - 1
  if (time <= times[0]) return (time - times[0]) / seconds
  if (time >= times[last]) return last + (time - times[last]) / seconds
  let low = 0
  let high = last
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2)
    if (times[middle] <= time) low = middle
    else high = middle
  }
  return low + (time - times[low]) / (times[high] - times[low])
}

/** Preserve the visible time window, including whitespace outside sparse candle data. */
export function remapChartViewport(previous, times, seconds) {
  if (!previous?.range || !previous.times.length || !times.length) return null
  const from = indexAt(times, timeAt(previous.times, previous.range.from, previous.seconds), seconds)
  const to = indexAt(times, timeAt(previous.times, previous.range.to, previous.seconds), seconds)
  return Number.isFinite(from) && Number.isFinite(to) && to > from ? { from, to } : null
}

export function captureChartWindow(snapshot) {
  if (!snapshot?.range || !snapshot.times.length) return null
  const from = timeAt(snapshot.times, snapshot.range.from, snapshot.seconds)
  const to = timeAt(snapshot.times, snapshot.range.to, snapshot.seconds)
  return Number.isFinite(from) && Number.isFinite(to) && to > from ? { from, to } : null
}

export function restoreChartWindow(window, times, seconds) {
  if (!window || !times.length || !Number.isFinite(window.from) || !Number.isFinite(window.to) || window.to <= window.from) return null
  const from = indexAt(times, window.from, seconds)
  const to = indexAt(times, window.to, seconds)
  return Number.isFinite(from) && Number.isFinite(to) && to > from ? { from, to } : null
}
