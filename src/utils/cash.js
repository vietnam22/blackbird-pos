// Nepal cash notes and the amounts a customer is likely to hand over for a bill.
// Notes in use: 5, 10, 20, 50, 100, 500, 1000.
// Suggestions are the exact bill, then the bill rounded up to 10, 50, 100, 500 and
// 1000: for Rs 120 that's 120, 150, 200, 500, 1000. Rounding to 5s and 20s is left
// out because it gives amounts nobody hands over (e.g. 40 for a Rs 25 bill). Any
// other amount can still be typed in.
export const NOTES = [5, 10, 20, 50, 100, 500, 1000]
const ROUND_TO = [10, 50, 100, 500, 1000]

export const likelyCashAmounts = (total) => {
  if (!(total > 0)) return []
  const amounts = new Set([total, ...ROUND_TO.map(n => Math.ceil(total / n) * n)])
  return [...amounts].sort((a, b) => a - b)
}
