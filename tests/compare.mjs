// node tests/compare.mjs predictions.json reviewed.csv
import { readFileSync } from 'node:fs'

// Support both PowerShell and Roundcut CSV exports, including multiline notes.
function csvRows(input) {
  const rows = []
  let quoted = false, row = [], field = ''
  const text = input.replace(/^\uFEFF/, '') + '\n'
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '"') {
      if (quoted && text[i+1] === '"') { field += '"'; i++ }
      else quoted = !quoted
    } else if (!quoted && (c === ',' || c === '\n')) {
      row.push(field.trim())
      field = ''
      if (c === '\n') {
        if (row.some(Boolean)) rows.push(row)
        row = []
      }
    } else field += c
  }
  if (quoted) throw Error('Incomplete CSV quoted field')
  return rows
}

export function reviewed(input) {
  const [header, ...rows] = csvRows(input)
  if (!header?.includes('Seconds') || !header.includes('Event')) throw Error('Expected Seconds and Event columns')
  return rows.map(row => ({
    kind: row[header.indexOf('Event')],
    time: Number(row[header.indexOf('Seconds')] || NaN),
  })).filter(m => m.kind === 'Kill' || m.kind === 'Death')
}

const round = n => Number(n.toFixed(4))
const ratio = (a, b) => b ? round(a / b) : null

// Order-preserving matching maximizes pair count, then minimizes total absolute
// timestamp error. A single prediction cannot satisfy two adjacent kills.
function score(pred, ref) {
  const dp = Array.from({ length: pred.length + 1 }, () => [])
  for (let i = 0; i <= pred.length; i++) {
    for (let j = 0; j <= ref.length; j++) {
      const choices = []
      if (i) choices.push({...dp[i-1][j], step: 'extra'})
      if (j) choices.push({...dp[i][j-1], step: 'missed'})
      const delta = Math.abs(pred[i-1] - ref[j-1])
      if (delta <= 1 + 1e-9) {
        const prev = dp[i-1][j-1]
        choices.push({tp: prev.tp + 1, error: prev.error + delta, step: 'match'})
      }
      dp[i][j] = choices.sort((a,b) => b.tp - a.tp || a.error - b.error)[0] ?? {tp: 0, error: 0}
    }
  }
  const pairs = [], missed = [], extra = []
  let i = pred.length, j = ref.length
  while (i || j) {
    const step = dp[i][j].step
    if (step === 'missed') missed.push(ref[--j])
    else if (step === 'extra') extra.push(pred[--i])
    else {
      const actual = pred[--i], expected = ref[--j]
      pairs.push({expected, actual, deltaSec: round(actual - expected)})
    }
  }
  const tp = pairs.length, fp = extra.length, fn = missed.length
  return {
    tp, fp, fn, precision: ratio(tp, tp+fp), recall: ratio(tp, tp+fn),
    meanAbsSec: ratio(dp[pred.length][ref.length].error, tp),
    maxAbsSec: tp ? Math.max(...pairs.map(p => Math.abs(p.deltaSec))) : null,
    missed: missed.reverse(), extra: extra.reverse(), pairs: pairs.reverse(),
  }
}

export function compare(predictions, reference) {
  const kinds = ['Kill', 'Death']
  for (const data of [predictions, reference]) {
    if (!Array.isArray(data) || data.some(m => !kinds.includes(m?.kind) || !Number.isFinite(m.time) || m.time < 0))
      throw Error('Expected Kill/Death events with finite, nonnegative time in seconds')
  }
  const times = (events, kind) => events.filter(m => m.kind === kind).map(m => m.time).sort((a,b) => a-b)
  return Object.fromEntries(kinds.map(kind => [kind, score(times(predictions,kind), times(reference,kind))]))
}

if (import.meta.main) {
  const [, , json, csv] = process.argv
  if (!json || !csv) throw Error('Usage: node tests/compare.mjs predictions.json reviewed.csv')
  const results = compare(JSON.parse(readFileSync(json, 'utf8').replace(/^\uFEFF/, '')), reviewed(readFileSync(csv, 'utf8')))
  console.log(JSON.stringify(results, null, 2))
}
