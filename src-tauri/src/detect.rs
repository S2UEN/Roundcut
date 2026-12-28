//! Offline detector for the 1080p VALORANT five-row kill feed.
//! Input is RGB24 at (1380, 86), sampled at 5 Hz. The HUD adds a yellow
//! tab at the local player's end of a row. Its side distinguishes kill
//! from death, independently of agent, weapon and displayed name.
const WIDTH: usize = 540;
const HEIGHT: usize = 220;

#[derive(Clone, Copy)]
struct Tab {
    row: usize,
    x: usize,
    kill: bool,
}

struct Track {
    tab: Tab,
    first: f64,
    last: f64,
    hits: usize,
}

#[derive(Default)]
pub struct Detector {
    tracks: Vec<Track>,
}

fn yellow(frame: &[u8], x: usize, y: usize) -> bool {
    let p = 3 * (y * WIDTH + x);
    let (r, g, b) = (frame[p], frame[p + 1], frame[p + 2]);
    r.min(g) >= 174 && r.abs_diff(g) <= 31 && r.min(g).saturating_sub(b) >= 48
}

fn find_tab(frame: &[u8], row: usize, kill: bool) -> Option<Tab> {
    let top = 10 + row * 39;
    let range = if kill { 5..320 } else { 517..523 };
    let mut best = 0;
    let mut found = None;
    for x in range {
        // Mirror the mask for the victim's side of the feed.
        let on = |dx: isize, dy| yellow(frame, (x as isize + if kill { dx } else { -dx }) as usize, top + dy);
        if !on(6, 16) || !on(6, 8) || !on(6, 24) {
            continue;
        }
        let mut score = 0;
        for dy in [3, 7, 10, 23, 26, 30] {
            score += (!on(-3, dy)) as usize;
            for dx in [1, 5, 10] {
                score += on(dx, dy) as usize;
            }
        }
        // Arrow tip protrudes five pixels from the vertical edge.
        for dy in [15, 16, 17, 18] {
            score += on(-3, dy) as usize;
            score += on(2, dy) as usize;
        }
        if score >= 28 && score > best {
            found = Some(Tab { row, x, kill });
            best = score;
        }
    }
    found
}

impl Detector {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn push(&mut self, t: f64, rgb: &[u8]) {
        if rgb.len() != WIDTH * HEIGHT * 3 || !t.is_finite() || t < 0.0 {
            return;
        }
        for row in 0..5 {
            for kill in [true, false] {
                let Some(tab) = find_tab(rgb, row, kill) else {
                    continue;
                };
                // Rows move only upward as the oldest entries expire. Match
                // each track once per frame, tolerating short HUD occlusions.
                let candidate = self.tracks.iter_mut()
                    .filter(|a| a.last < t && t - a.last <= 0.85 && a.tab.kill == kill
                        && a.tab.row >= row && a.tab.x.abs_diff(tab.x) <= 5)
                    .min_by_key(|a| a.tab.row - row);
                if let Some(track) = candidate {
                    track.last = t;
                    track.tab = tab;
                    track.hits += 1;
                } else {
                    self.tracks.push(Track { tab, first: t, last: t, hits: 1 });
                }
            }
        }
    }

    pub fn finish(self) -> Vec<(f64, bool)> {
        self.tracks.into_iter().filter(|track| track.hits >= 3)
            .map(|track| (track.first, track.tab.kill)).collect()
    }
}
#[cfg(test)]
mod tests {
    use super::*;

    // Generate abstract yellow HUD shapes only. No recording data is needed.
    fn frame(tabs: &[(usize, usize, bool)]) -> Vec<u8> {
        let mut rgb = vec![0u8; WIDTH * HEIGHT * 3];
        for &(row, x, kill) in tabs {
            for dy in 0..34usize {
                let tip = 6usize.saturating_sub(dy.abs_diff(16));
                for dx in -(tip as isize)..13 {
                    let col = (x as isize + if kill { dx } else { -dx }) as usize;
                    let p = 3 * ((10 + 39 * row + dy) * WIDTH + col);
                    rgb[p..p + 3].copy_from_slice(&[232, 236, 120]);
                }
            }
        }
        rgb
    }

    #[test]
    fn tabs_move_up_and_two_kills_can_have_the_same_width() {
        let mut detector = Detector::new();
        let first = frame(&[(3, 120, true)]);
        let both = frame(&[(2, 120, true), (4, 120, true)]);
        let traded = frame(&[(1, 120, true), (3, 120, true), (4, 519, false)]);
        for (tick, image) in [&first, &first, &both, &both, &traded, &traded, &traded]
            .into_iter().enumerate()
        {
            detector.push(tick as f64 / 5.0, image);
        }
        assert_eq!(detector.finish(), [(0.0, true), (0.4, true), (0.8, false)]);
    }

    #[test]
    fn brief_occlusion_does_not_duplicate_a_death() {
        let mut detector = Detector::new();
        let death = frame(&[(2, 519, false)]);
        let blank = frame(&[]);
        for (tick, image) in [&death, &death, &blank, &blank, &death, &death, &death]
            .into_iter().enumerate()
        {
            detector.push(tick as f64 / 5.0, image);
        }
        assert_eq!(detector.finish(), [(0.0, false)]);
    }

    #[test]
    fn ignores_transient_tabs_and_flat_yellow_screens() {
        let mut detector = Detector::new();
        let flash = frame(&[(4, 180, true)]);
        let flat = [232, 236, 120].repeat(WIDTH * HEIGHT);
        for (tick, image) in [&flash, &flash, &flat, &flat, &flat].into_iter().enumerate() {
            detector.push(tick as f64 / 5.0, image);
        }
        assert!(detector.finish().is_empty());
    }
}
