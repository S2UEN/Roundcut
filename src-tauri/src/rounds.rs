//! 1080p round HUD. A 1:3x countdown anchors each live round. Compare the
//! two score shapes before and after play, without OCR, team colors or names.
//! The left HUD score belongs to the player's team even after switching sides.
const WIDTH: usize = 400;
const HEIGHT: usize = 94;
type Score = [u32; 20];
type Pair = [Score; 2];

// White strokes of the minute and tens digits, skipping the colon and units.
// Each row packs two 16px fields. The changing units cannot split an anchor.
const LIVE: [u32; 25] = [
    0x03f80380, 0x0ffc03e0, 0x1e1e03f0, 0x1c0f03f8, 0x380703b8, 0x38000380, 0x38000380, 0x38000380,
    0x18000380, 0x1c000380, 0x0f000380, 0x07c00380, 0x0fc00380, 0x1e000380, 0x1c000380, 0x38000380,
    0x38000380, 0x30000380, 0x30000380, 0x38000380, 0x38070380, 0x1c0f0380, 0x1e1e0380, 0x0ffc0380,
    0x03f00380,
];

#[derive(serde::Serialize, Debug)]
pub struct Round {
    pub number: usize,
    pub start: f64,
    pub live: f64,
    pub end: f64,
    pub won: bool,
}

struct Sample {
    t: f64,
    score: Pair,
    live: bool,
}

#[derive(Default)]
pub struct RoundDetector {
    samples: Vec<Sample>,
}

fn white(rgb: &[u8], x: usize, y: usize, width: usize) -> u32 {
    let first = (y * WIDTH + x) * 3;
    rgb[first..first + width * 3]
        .chunks_exact(3)
        .enumerate()
        .fold(0, |mask, (i, p)| {
            mask | (u32::from(p[0].min(p[1]).min(p[2]) >= 221) << i)
        })
}

fn ink(mask: &[u32]) -> u32 {
    mask.iter().map(|row| row.count_ones()).sum()
}

// Sørensen–Dice distance. Blank frames are never considered a valid match.
fn distance(a: &[u32], b: &[u32]) -> f64 {
    let total = ink(a) + ink(b);
    if total == 0 {
        return 1.0;
    }
    let different: u32 = a.iter().zip(b).map(|(x, y)| (x ^ y).count_ones()).sum();
    f64::from(different) / f64::from(total)
}

fn valid(mask: &Score) -> bool {
    (30..=245).contains(&ink(mask))
}

// Score templates are learned locally around the live clock. A vote suppresses
// temporary menu overlays and map highlights showing through the translucent HUD.
fn consensus(window: &[Sample]) -> Option<Pair> {
    let mut result = [[0; 20]; 2];
    for (side, mask) in result.iter_mut().enumerate() {
        let mut count = 0;
        let mut votes = [[0usize; 28]; 20];
        for frame in window {
            let digit = &frame.score[side];
            if !valid(digit) {
                continue;
            }
            count += 1;
            for (row, mut bits) in votes.iter_mut().zip(digit.iter().copied()) {
                while bits != 0 {
                    row[bits.trailing_zeros() as usize] += 1;
                    bits &= bits - 1;
                }
            }
        }
        if count < 5 {
            return None;
        }
        for (out, row) in mask.iter_mut().zip(votes) {
            for (bit, n) in row.into_iter().enumerate() {
                if n * 5 >= count * 3 {
                    *out |= 1 << bit;
                }
            }
        }
        if !valid(mask) {
            return None;
        }
    }
    Some(result)
}

fn winner(before: &Pair, after: &Pair) -> Option<usize> {
    let [left, right] = std::array::from_fn(|i| distance(&before[i], &after[i]));
    if left > 0.16 && right < 0.12 {
        Some(0)
    } else if right > 0.16 && left < 0.12 {
        Some(1)
    } else {
        None
    }
}

fn stable(frames: &[Sample], test: impl Fn(&Sample) -> bool) -> Option<usize> {
    // At 5 Hz require five confirmations in two seconds, returning the first.
    let mut matches = std::collections::VecDeque::<usize>::new();
    for (i, f) in frames.iter().enumerate() {
        if !test(f) {
            continue;
        }
        while matches.front().is_some_and(|&j| f.t - frames[j].t > 2.01) {
            matches.pop_front();
        }
        matches.push_back(i);
        if matches.len() == 5 {
            return matches.front().copied();
        }
    }
    None
}

fn transition(play: &[Sample], before: &Pair, next: Option<&Pair>) -> Option<(f64, bool)> {
    if let Some(after) = next {
        let side = winner(before, after)?;
        let i = stable(play, |s| {
            distance(&s.score[1 - side], &before[1 - side]) < 0.18
                && distance(&s.score[side], &before[side]) > 0.16
                && distance(&s.score[side], &after[side]) < 0.17
        })?;
        return Some((play[i].t, side == 0));
    }
    // The final point has no subsequent buy phase. Require a stable new
    // shape while the other team's score stays legible and unchanged.
    // Reject temporary flashes: a genuine point cannot revert to the old score.
    let last_old = play
        .iter()
        .rposition(|s| (0..2).all(|j| distance(&s.score[j], &before[j]) < 0.10));
    for i in last_old.map_or(0, |n| n + 1)..play.len() {
        let now = &play[i].score;
        if !now.iter().all(valid) {
            continue;
        }
        let Some(side) = winner(before, now) else {
            continue;
        };
        let window = &play[i..(i + 10).min(play.len())];
        let Some(after) = consensus(window) else {
            continue;
        };
        if winner(before, &after) == Some(side)
            && distance(&now[side], &after[side]) < 0.15
            && window
                .iter()
                .filter(|s| {
                    distance(&s.score[side], &after[side]) < 0.16
                        && distance(&s.score[1 - side], &before[1 - side]) < 0.18
                })
                .count()
                >= 5
        {
            return Some((play[i].t, side == 0));
        }
    }
    None
}

impl RoundDetector {
    pub fn new() -> Self {
        Self::default()
    }
    pub fn push(&mut self, t: f64, rgb: &[u8]) {
        if rgb.len() != WIDTH * HEIGHT * 3
            || !t.is_finite()
            || t < 0.0
            || self.samples.last().is_some_and(|prev| prev.t >= t)
        {
            return;
        }
        let clock: [u32; 25] = std::array::from_fn(|i| {
            white(rgb, 170, 35 + i, 16) | (white(rgb, 196, 35 + i, 16) << 16)
        });
        let score = [49, 324].map(|x| std::array::from_fn(|i| white(rgb, x, 41 + i, 28)));
        self.samples.push(Sample {
            t,
            score,
            live: distance(&clock, &LIVE) < 0.14,
        });
    }
    pub fn finish(self) -> Vec<Round> {
        let frames = &self.samples;
        let mut anchors = vec![];
        let mut i = 0;
        while i < frames.len() {
            if !frames[i].live {
                i += 1;
                continue;
            }
            let end = frames.partition_point(|s| s.t < frames[i].t + 12.0);
            if frames[i..end].iter().filter(|s| s.live).count() >= 7 {
                let start = frames.partition_point(|s| s.t < frames[i].t - 8.0);
                let stop = frames.partition_point(|s| s.t < frames[i].t + 9.0);
                anchors.push((i, consensus(&frames[start..stop])));
                i = end;
            } else {
                i += 1;
            }
        }
        // Looking into a bright sky around barrier drop can thicken both
        // score digits for the entire template window. Only retry an
        // isolated unreadable anchor when the score in the preceding buy
        // phase explains BOTH adjacent points. Never infer a winner from
        // a single ambiguous digit or alter an already valid transition.
        for k in 1..anchors.len().saturating_sub(1) {
            let (Some(prev), Some(next)) = (anchors[k-1].1, anchors[k+1].1) else { continue };
            if anchors[k].1.is_some_and(|ref current|
                winner(&prev, current).is_some() || winner(current, &next).is_some()
            ) {
                continue;
            }
            let time = frames[anchors[k].0].t;
            let begin = frames.partition_point(|s| s.t < time - 26.);
            let end = frames.partition_point(|s| s.t < time - 16.);
            if let Some(buy) = consensus(&frames[begin..end]) {
                if winner(&prev, &buy).is_some() && winner(&buy, &next).is_some() {
                    anchors[k].1 = Some(buy);
                }
            }
        }
        let mut rounds: Vec<Round> = Vec::new();
        for (k, (index, template)) in anchors.iter().enumerate() {
            let Some(before) = template else { continue };
            let live = frames[*index].t;
            let next = anchors.get(k + 1);
            let stop = next.map_or(frames.len(), |a| a.0);
            let start = frames.partition_point(|s| s.t < live + 2.);
            let Some((end, won)) = transition(
                &frames[start..stop],
                before,
                next.and_then(|a| a.1.as_ref()),
            ) else {
                continue;
            };
            let from = frames.partition_point(|s| s.t < live - 50.);
            let start = if let Some(prev) = rounds.last().filter(|r| r.number == k) {
                // The new score appears during the six-second round outro.
                // Buy phases last 30s, or 45s at the beginning of a half.
                let gap = live - prev.end;
                let buy = if gap >= 48.0 { 45.0 } else { 30.0 };
                (((live - buy) * 5.0).round() / 5.0).max(prev.end)
            } else {
                let intro = &frames[from..*index];
                stable(intro, |s| {
                    (0..2).all(|j| distance(&s.score[j], &before[j]) < 0.19)
                })
                .map_or(live, |j| intro[j].t)
            };
            rounds.push(Round {
                number: k + 1,
                start,
                live,
                end,
                won,
            });
        }
        rounds
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const OLD: Score = [0b111; 20];
    const NEW: Score = [0b111000; 20];

    fn sample(frame: usize, score: Pair, live: bool) -> Sample {
        Sample {
            t: frame as f64 / 5.0,
            score,
            live,
        }
    }

    #[test]
    fn outcomes_require_one_persistent_score_change() {
        let mut detector = RoundDetector::new();
        for i in 0..500 {
            let score = if i < 150 {
                [OLD, OLD]
            } else if i < 450 {
                [NEW, OLD]
            } else {
                [NEW, NEW]
            };
            detector.samples.push(sample(
                i,
                score,
                (60..109).contains(&i) || (335..384).contains(&i),
            ));
        }
        let rounds = detector.finish();
        assert_eq!(rounds.len(), 2);
        assert_eq!(
            (
                rounds[0].start,
                rounds[0].live,
                rounds[0].end,
                rounds[0].won
            ),
            (0.0, 12.0, 30.0, true)
        );
        assert_eq!(
            (
                rounds[1].start,
                rounds[1].live,
                rounds[1].end,
                rounds[1].won
            ),
            (37.0, 67.0, 90.0, false)
        );
    }

    #[test]
    fn overlays_and_short_lived_changes_are_not_rounds() {
        let original = [OLD, OLD];
        let flash: Vec<_> = (0..45)
            .map(|i| sample(i, if i < 15 { [NEW, OLD] } else { original }, false))
            .collect();
        assert!(transition(&flash, &original, None).is_none());
        assert!(winner(&original, &[NEW, NEW]).is_none());
        let mut detector = RoundDetector::new();
        for i in 0..80 {
            detector
                .samples
                .push(sample(i, if i < 50 { original } else { [OLD, NEW] }, i < 4));
        }
        assert!(detector.finish().is_empty());
    }
}
