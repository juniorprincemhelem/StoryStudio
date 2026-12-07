/**
 * Smooth image-to-beat assignments into non-decreasing story order.
 * L1 isotonic regression via dynamic programming: finds the non-decreasing
 * sequence of beat indices closest (sum of absolute differences) to the
 * original picks. Robust to a few outliers; ties keep the original pick.
 */
export function smoothBeatOrder(picks: number[], beatCount: number): number[] {
  const n = picks.length
  if (n === 0 || beatCount <= 0) return picks.slice()
  const maxBeat = beatCount - 1
  const clamped = picks.map(p => Math.max(0, Math.min(maxBeat, Math.round(p))))
  const INF = Number.POSITIVE_INFINITY
  const cost: number[][] = []
  const prefixArg: number[][] = []
  for (let i = 0; i < n; i++) {
    cost.push(new Array(beatCount).fill(INF))
    prefixArg.push(new Array(beatCount).fill(0))
    let bestK = 0
    for (let j = 0; j < beatCount; j++) {
      let base = 0
      if (i > 0) {
        const k = prefixArg[i - 1][j]
        base = cost[i - 1][k]
      }
      const move = Math.abs(j - clamped[i])
      cost[i][j] = base + move + (move > 0 ? 1e-6 : 0)
      if (cost[i][j] < cost[i][bestK]) bestK = j
      prefixArg[i][j] = bestK
    }
  }
  const result: number[] = new Array(n).fill(0)
  let j = prefixArg[n - 1][maxBeat]
  result[n - 1] = j
  for (let i = n - 1; i > 0; i--) {
    j = prefixArg[i - 1][j]
    result[i - 1] = j
  }
  return result
}
