//! Read layout cues from 1080p footage. Never infer a rated queue just
//! because a match reached 13 rounds. The results card names the queue.
#[derive(Default)]
pub struct Hud {
    banner: [usize; 3],
    streak: [usize; 3],
    result: Option<f64>,
    tdm_first: Option<f64>,
    tdm_ticks: usize,
    solo_frames: usize,
    enemy_votes: [u8; 5],
    pub solo: Vec<f64>,
    /// Aligned with solo. None means the HUD did not give a stable count.
    pub opponents: Vec<Option<u8>>,
}

fn colored(px: &[u8]) -> bool {
    (px[1] > 125 && px[1].saturating_sub(px[0]) > 60 && px[2] > 90)
        || (px[0] > 135 && px[0].saturating_sub(px[1]) > 65 && px[0].saturating_sub(px[2]) > 42)
}

// The two colored rules stop a fixed distance from each queue name.
// Measure both edges, excluding the fade-in and the underlying scoreboard.
fn banner(rgb: &[u8]) -> Option<usize> {
    // Agent select can form the same horizontal silhouette on a solid
    // background. A result rule is thin and separated from its surroundings.
    if [21, 35].iter().any(|y| colored(&rgb[3 * (400 * y + 12)..])) {
        return None;
    }
    let line = |x: usize| {
        (26..30)
            .filter(|y| {
                let k = 3 * (y * 400 + x);
                colored(&rgb[k..]) && colored(&rgb[3 * (y * 400 + 399 - x)..])
            })
            .count()
            >= 2
    };
    if !(6..70).step_by(6).all(line) || line(124) {
        return None;
    }
    let stop = (70..123).find(|&x| !line(x))?;
    match stop {
        110..=116 => Some(0),
        100..=106 => Some(1),
        72..=78 => Some(2),
        _ => None,
    }
}

// Count high-contrast edges within compact agent portraits. Empty slots
// show the tinted scene. Require both a remaining ally and a live enemy.
fn portrait(rgb: &[u8], x: usize) -> usize {
    let mut edges = 0;
    for y in 2..14 {
        for i in x - 7..=x + 7 {
            let k = 3 * (y * 560 + i);
            let mut contrast = 0u16;
            for j in k..k + 3 {
                contrast +=
                    rgb[j].abs_diff(rgb[j + 3]) as u16 + rgb[j].abs_diff(rgb[j + 1680]) as u16;
            }
            edges += (contrast > 145) as usize;
        }
    }
    edges
}

// The first opponent has already been checked. Living portraits pack toward
// the clock, so a gap followed by another portrait is ambiguous. Darker
// portraits can show fewer edges than the first slot's detection threshold.
fn opponents(party: &[u8]) -> Option<usize> {
    let mut count = 1;
    let mut gap = false;
    for x in [429, 462, 494, 527] {
        match portrait(party, x) {
            0..=17 => gap = true,
            22.. if !gap => count += 1,
            _ => return None,
        }
    }
    Some(count)
}

impl Hud {
    pub fn push(&mut self, t: f64, score: &[u8], party: &[u8]) {
        let candidate = banner(score);
        for queue in 0..3 {
            if candidate != Some(queue) {
                self.streak[queue] = 0;
                continue;
            }
            self.streak[queue] += 1;
            if self.streak[queue] > self.banner[queue] {
                self.banner[queue] = self.streak[queue];
                if self.streak[queue] >= 3 && queue == 2 {
                    self.result = Some((t - 0.2 * (self.streak[queue] - 1) as f64).max(0.));
                }
            }
        }
        // TDM stage indicator has four bright bars with three narrow breaks.
        let value = |x: usize| {
            let k = 3 * (33 * 400 + x);
            (score[k] as i32 + score[k + 1] as i32 + score[k + 2] as i32) / 3
        };
        if [166, 200, 234]
            .iter()
            .all(|&x| value(x - 5) > value(x) + 24 && value(x + 5) > value(x) + 24)
        {
            self.tdm_ticks += 1;
            self.tdm_first.get_or_insert(t);
        }
        if portrait(party, 131) < 15
            && portrait(party, 164) > 27
            && portrait(party, 396) > 26
            && [98, 66, 33].iter().all(|&x| portrait(party, x) < 18)
        {
            self.solo_frames += 1;
            if self.solo_frames <= 4 {
                if let Some(n) = opponents(party) {
                    self.enemy_votes[n - 1] += 1;
                }
            }
            if self.solo_frames == 4 {
                self.solo.push((t - 0.6).max(0.));
                // Freeze the opening count. A kill later in a 1v3 should
                // not relabel the original situation as a 1v2.
                self.opponents.push(
                    self.enemy_votes
                        .iter()
                        .position(|&n| n >= 3)
                        .map(|i| i as u8 + 1),
                );
            }
        } else {
            self.solo_frames = 0;
            self.enemy_votes = [0; 5];
        }
    }

    pub fn mode(&self, rounds: usize) -> &'static str {
        match self.banner.iter().enumerate().max_by_key(|(_, n)| **n) {
            Some((0, 3..)) => "Swiftplay",
            Some((1, 3..)) => "Competitive",
            Some((2, 3..)) => "Team Deathmatch",
            _ if rounds > 0 => "Standard",
            _ if self.tdm_ticks >= 45 => "Team Deathmatch",
            _ => "Unknown",
        }
    }
    pub fn tdm_bounds(&self) -> (Option<f64>, Option<f64>) {
        (
            self.tdm_first,
            self.result
                .filter(|end| self.tdm_first.is_none_or(|start| *end > start)),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn party(n: usize) -> Vec<u8> {
        let mut frame = vec![0; 560 * 24 * 3];
        for x in [164, 396, 429, 462, 494, 527].into_iter().take(n + 1) {
            for y in 2..14 {
                for i in (x - 7..=x + 7).step_by(2) {
                    let k = 3 * (y * 560 + i);
                    frame[k..k + 3].fill(200);
                }
            }
        }
        frame
    }

    #[test]
    fn freeze_each_opening_enemy_count_despite_one_noisy_sample_and_later_kills() {
        let mut hud = Hud::default();
        let score = vec![0; 400 * 94 * 3];
        for n in 1..=5 {
            let t = n as f64 * 10.;
            for (i, count) in [n, 1, n, n, 1, 1, 1, 1, 0].into_iter().enumerate() {
                hud.push(t + i as f64 * 0.2, &score, &party(count));
            }
        }
        assert_eq!(hud.solo, vec![10., 20., 30., 40., 50.]);
        assert_eq!(
            hud.opponents,
            vec![Some(1), Some(2), Some(3), Some(4), Some(5)]
        );
    }

    #[test]
    fn ambiguous_counts_do_not_invent_an_enemy_or_remove_the_solo_event() {
        let mut hud = Hud::default();
        let score = vec![0; 400 * 94 * 3];
        for (i, n) in [3, 3, 2, 2].into_iter().enumerate() {
            hud.push(10. + i as f64 * 0.2, &score, &party(n));
        }
        assert_eq!(hud.solo, vec![10.]);
        assert_eq!(hud.opponents, vec![None]);

        let mut gapped = party(3);
        for y in 0..24 {
            gapped[3 * (y * 560 + 420)..3 * (y * 560 + 438)].fill(0);
        }
        assert_eq!(opponents(&gapped), None);
    }

    #[test]
    fn queue_needs_stable_symmetric_rules() {
        for (stop, mode) in [
            (113, "Swiftplay"),
            (103, "Competitive"),
            (75, "Team Deathmatch"),
            (119, "Standard"),
        ] {
            let mut frame = vec![0; 400 * 94 * 3];
            let mut hud = Hud::default();
            for y in 26..30 {
                for x in 0..stop {
                    for p in [x, 399 - x] {
                        let k = 3 * (y * 400 + p);
                        frame[k..k + 3].copy_from_slice(&[40, 230, 180]);
                    }
                }
            }
            for i in 0..3 {
                hud.push(i as f64, &frame, &[0; 560 * 24 * 3]);
            }
            assert_eq!(hud.mode(8), mode);
            assert!(hud.solo.is_empty());
            frame[3 * (21 * 400 + 12)..][..3].copy_from_slice(&[40, 230, 180]);
            assert_eq!(banner(&frame), None);
        }
    }
}
