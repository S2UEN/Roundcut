//! Offline detector for the 1080p VALORANT five-row kill feed.
//! Input is RGB24 at (1380, 86), sampled at 5 Hz. The HUD adds a yellow
//! tab at the local player's end of a row. Its side distinguishes kill
//! from death, independently of agent, weapon and displayed name.
const WIDTH: usize = 540;
const HEIGHT: usize = 220;
#[path = "feed_details.rs"]
mod details;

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
    returns: usize,
    details: details::Votes,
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

// Phoenix's Run It Back return carries the same yellow tab as a kill.
// The victim's disc is red for an enemy and green for the local player.
// The icon slides horizontally with the width of the victim's name.
fn phoenix_return(frame: &[u8], tab: Tab) -> bool {
    let y = 26 + tab.row * 39;
    let pixel = |x: usize, y: usize| {
        let i = 3 * (y * WIDTH + x);
        (frame[i], frame[i + 1], frame[i + 2])
    };
    let white = |x, y| {
        let (r, g, b) = pixel(x, y);
        r.min(g).min(b) >= 190
    };
    let disc = |x, y| {
        let (r, g, b) = pixel(x, y);
        if tab.kill {
            r > 165 && r.saturating_sub(g.max(b)) > 60
        } else {
            g > 130 && g.saturating_sub(r) > 35 && b > r
        }
    };
    let start = if tab.kill { tab.x + 90 } else { 130 };
    (start..470).any(|x| {
        white(x, y - 19) && white(x, y + 20) &&
        white(x - 19, y) && white(x + 19, y) &&
        white(x - 14, y - 13) && white(x + 14, y - 13) &&
        white(x - 14, y + 14) && white(x + 14, y + 14) &&
        disc(x - 7, y - 8) && disc(x, y - 8) && disc(x + 7, y - 8) &&
        white(x - 8, y + 2) && white(x + 8, y + 2) && white(x, y + 3)
    })
}

fn find_tab(frame: &[u8], row: usize, kill: bool) -> Option<Tab> {
    let top = 10 + row * 39;
    let range = if kill { 5..320 } else { 517..523 };
    let mut best = 0;
    let mut found = None;
    for x in range {
        // Mirror the mask for the victim's side of the feed.
        let on = |dx: isize, dy| yellow(frame, (x as isize + if kill { dx } else { -dx }) as usize, top + dy);
        if !on(6, 16) || !on(6, 8) {
            continue;
        }
        // Some agent portraits overlap the bottom of the yellow tab.
        // In that case require a narrow uninterrupted rim around the
        // portrait, the arrow tip and a clear outer edge. A bright shirt
        // or flat yellow panel alone cannot satisfy this silhouette.
        if !on(6, 24) {
            if on(-3, 16) && on(-3, 17) && on(10, 14)
                && [3, 8, 23, 26, 29, 31].iter()
                    .filter(|&&y| (on(0,y) || on(1,y)) && !on(-3,y)).count() >= 5
                && [3, 7, 11, 15, 19, 23, 27].iter()
                    .filter(|&&dx| (on(dx, 0)||on(dx,1)) && (on(dx, 32)||on(dx,33))).count() >= 4
                && best < 28
            {
                best = 28;
                found = Some(Tab { row, x, kill });
            }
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
                let returns = usize::from(phoenix_return(rgb, tab));
                // Rows move only upward as the oldest entries expire. Match
                // each track once per frame, tolerating short HUD occlusions.
                // Prefer a fresh row over a fading five-second-old one.
                // A lone row can last longer during match-end slow motion.
                let candidate = self.tracks.iter_mut()
                    .filter(|a| a.last < t && t - a.last <= 0.85 && a.tab.kill == kill
                        && a.tab.row >= row && a.tab.x.abs_diff(tab.x) <= 5)
                    .min_by_key(|a| (t - a.first >= 5.0, a.tab.row - row));
                if let Some(track) = candidate {
                    track.last = t;
                    track.tab = tab;
                    track.hits += 1;
                    track.returns += returns;
                    if kill && returns == 0 {
                        track.details.observe(rgb, tab);
                    }
                } else {
                    let mut details = details::Votes::default();
                    if kill && returns == 0 {
                        details.observe(rgb, tab);
                    }
                    self.tracks.push(Track { tab, first: t, last: t, hits: 1, returns, details });
                }
            }
        }
    }

    #[cfg(test)]
    pub fn finish(self) -> Vec<(f64, bool)> {
        self.finish_detailed().into_iter().map(|(t, kill, _, _)| (t, kill)).collect()
    }

    pub fn finish_detailed(self) -> Vec<(f64, bool, Option<&'static str>, Option<bool>)> {
        let mut events = Vec::new();
        let mut previous_death: Option<Track> = None;
        let mut recent_kills: Vec<Track> = Vec::new();
        for track in self.tracks.into_iter().filter(|tr| tr.hits >= 3 && tr.returns * 2 < tr.hits) {
            if !track.tab.kill {
                // A long flash can hide the entire feed and split one death
                // across two tracks. Both fragments must fit inside one
                // five-second feed lifetime. Overlapping rows are distinct.
                if previous_death.as_ref().is_some_and(|old| {
                    old.last < track.first && old.tab.row >= track.tab.row &&
                    track.last - old.first <= 5.0
                }) {
                    continue;
                }
                events.push((track.first, false, None, None));
                previous_death = Some(track);
            } else {
                let (weapon, headshot) = track.details.result();
                // Flash recovery can redraw an old row beside a new kill.
                // Width, weapon and shot type must agree. Never merge
                // overlapping rows or independent full-lifetime kills.
                recent_kills.retain(|old| track.first - old.first <= 5.0);
                if weapon.is_some() && recent_kills.iter().any(|old| {
                    old.last < track.first && old.tab.row >= track.tab.row &&
                    old.tab.x.abs_diff(track.tab.x) <= 1 && track.last - old.first <= 5.0 &&
                    old.details.result() == (weapon, headshot)
                }) {
                    continue;
                }
                events.push((track.first, true, weapon, headshot));
                recent_kills.push(track);
            }
        }
        events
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
    fn local_phoenix_return_is_not_a_death() {
        let mut rgb = frame(&[(0, 519, false)]);
        let mut detector = Detector::new();
        for y in 6..=46usize {
            for x in 360..=400usize {
                let d = x.abs_diff(380).pow(2) + y.abs_diff(26).pow(2);
                let p = 3 * (y * WIDTH + x);
                let white = d >= 18 * 18 || (28..=29).contains(&y);
                rgb[p..p + 3].copy_from_slice(if white { &[255; 3] } else { &[80, 180, 150] });
            }
        }
        for i in 0..5 { detector.push(i as f64 / 5., &rgb); }
        assert!(detector.finish().is_empty());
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
    fn old_row_cannot_claim_a_similar_width_kill_five_seconds_later() {
        let mut detector = Detector::new();
        let first = frame(&[(0, 144, true)]);
        let second = frame(&[(1, 140, true)]);
        let shifted = frame(&[(0, 140, true)]);
        for tick in 0..31 {
            let image = match tick {
                0..=24 => &first,
                25 => &second,
                _ => &shifted,
            };
            detector.push(tick as f64 / 5.0, image);
        }
        assert_eq!(detector.finish(), [(0.0, true), (5.0, true)]);
    }

    #[test]
    fn slow_motion_does_not_split_a_lingering_row() {
        let mut detector = Detector::new();
        let image = frame(&[(0, 140, true)]);
        for tick in 0..40 {
            detector.push(tick as f64 / 5.0, &image);
        }
        assert_eq!(detector.finish(), [(0.0, true)]);
    }

    #[test]
    fn flash_can_split_a_death_but_a_new_full_row_is_distinct() {
        for (last_tick, expected) in [(24, 1), (42, 2)] {
            let mut detector = Detector::new();
            let death = frame(&[(2, 519, false)]);
            let blank = frame(&[]);
            let returned = frame(&[(0, 519, false)]);
            for tick in 0..=last_tick {
                let image = match tick {
                    0..=11 => &death,
                    12..=19 => &blank,
                    _ => &returned,
                };
                detector.push(tick as f64 / 5.0, image);
            }
            assert_eq!(detector.finish().len(), expected);
        }
    }

    #[test]
    fn phoenix_return_does_not_hide_a_real_kill_in_the_next_row() {
        let mut detector = Detector::new();
        let mut image = frame(&[(1, 122, true), (2, 145, true)]);
        // Synthetic red disc with a white outline and a three-pronged centre.
        for y in 44usize..=86 {
            for x in 329usize..=371 {
                let dx = x.abs_diff(350);
                let dy = y.abs_diff(65);
                let squared = dx * dx + dy * dy;
                let p = 3 * (y * WIDTH + x);
                let white = (18*18..=21*21).contains(&squared)
                    || ((dx < 3 || dx == 8) && (66..70).contains(&y));
                image[p..p+3].copy_from_slice(if white { &[248; 3] } else { &[240, 88, 90] });
            }
        }
        for tick in 0..5 {
            detector.push(tick as f64 / 5.0, &image);
        }
        assert_eq!(detector.finish(), [(0.0, true)]);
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
