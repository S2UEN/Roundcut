//! 1080p kill-feed details. These are approximate shape measurements, not
//! player-name offsets. The killer, assists and victim can all vary in width.
use super::{Tab, WIDTH};

const WEAPONS: [&str; 11] = [
    "Vandal",
    "Phantom",
    "Guardian",
    "Operator",
    "Tour de Force",
    "Headhunter",
    "Sheriff",
    "Bandit",
    "Ghost",
    "Frenzy",
    "Bulldog",
];

#[derive(Default)]
pub(super) struct Votes {
    frames: usize,
    weapons: [usize; WEAPONS.len()],
    heads: usize,
}

impl Votes {
    pub(super) fn observe(&mut self, rgb: &[u8], tab: Tab) {
        let row = Row {
            rgb,
            left: tab.x + 66,
            top: 8 + tab.row * 39,
        };
        self.frames += 1;
        if let Some(index) = row.weapon() {
            self.weapons[index] += 1;
        }
        self.heads += row.headshot() as usize;
    }

    pub(super) fn result(&self) -> (Option<&'static str>, Option<bool>) {
        // Don't guess from a transient frame or a partially obscured row.
        let confident = |hits| hits >= 3 && hits * 5 >= self.frames * 3;
        let weapon = self
            .weapons
            .iter()
            .position(|&hits| confident(hits))
            .map(|i| WEAPONS[i]);
        let headshot = if confident(self.heads) {
            Some(true)
        } else if weapon.is_some() && self.heads == 0 {
            Some(false)
        } else {
            None
        };
        (weapon, headshot)
    }
}

struct Row<'a> {
    rgb: &'a [u8],
    left: usize,
    top: usize,
}

impl Row<'_> {
    fn white(&self, x: usize, y: usize) -> bool {
        let i = 3 * ((self.top + y) * WIDTH + x);
        self.rgb[i].min(self.rgb[i + 1]).min(self.rgb[i + 2]) >= 205
    }

    fn headshot(&self) -> bool {
        // The reticle has a hollow centre, two horizontal arms, a thin
        // vertical stroke on each side and four short diagonal ticks.
        (self.left + 25..469).any(|x| {
            let lit = |dx: isize, y| self.white((x as isize + dx) as usize, y);
            if lit(0, 19) || (!lit(-6, 19) && !lit(6, 19)) {
                return false;
            }
            let arms = [-10, -9, -8, -7, -6, -5, 5, 6, 7, 8, 9, 10]
                .iter()
                .filter(|&&d| lit(d, 18) || lit(d, 19))
                .count();
            if arms < 7 {
                return false;
            }
            let vertical = [9, 10, 11, 12, 13, 25, 26, 27, 28, 29]
                .iter()
                .filter(|&&y| (-1..=1).any(|d| lit(d, y)))
                .count();
            let ticks = [-1, 1]
                .iter()
                .flat_map(|s| [(s * 6, 13), (s * 6, 24)])
                .filter(|&(d, y)| (d - 1..=d + 1).any(|k| lit(k, y) || lit(k, y + 1)))
                .count();
            vertical >= 8
                && (ticks == 4 && arms >= 10
                    || ticks >= 2
                        && [-1, 1].iter().any(|s| {
                            (5..=11).all(|d| lit(s * d, 19) && lit(s * d, 18))
                                && (8..=10).all(|d| !lit(s * d, 16) && !lit(s * d, 21))
                        }))
                && !lit(-2, 19)
                && !lit(2, 19)
        })
    }

    fn weapon(&self) -> Option<usize> {
        // Use the longest white span in the upper receiver, then check
        // the stock, grip, magazine and muzzle separately. Reject other
        // shapes including white text, horizontal graph lines and flashes.
        let mut best = (0, 0);
        for y in 11..=14 {
            let mut start = self.left;
            for x in self.left..480 {
                if !self.white(x, y) {
                    if x - start > best.1 {
                        best = (start, x - start);
                    }
                    start = x + 1;
                }
            }
        }
        let (x, width) = best;
        if !(22..=130).contains(&width) || x + width > 461 {
            return None;
        }
        let lit = |d: isize, y| self.white((x as isize + d) as usize, y);
        let all = |parts: &[(isize, usize)]| parts.iter().all(|&(d, y)| lit(d, y));
        let clear = |parts: &[(isize, usize)]| parts.iter().all(|&(d, y)| !lit(d, y));
        match width {
            // Suppressor extends beyond the slide. A wide gap below the
            // muzzle separates a Ghost from rifles with a similar span.
            // Width 64 can also be a Vandal, so check the silhouette first.
            w if (58..=64).contains(&w)
                    && all(&[(4, 24), (7, 17), (20, 17), (31, 13), (42, 11), (55, 12)])
                    && clear(&[(14, 23), (31, 18), (45, 16), (56, 16)]) =>
            {
                Some(8)
            }
            // Frenzy's long vertical magazine is offset from its grip.
            22..=29
                if all(&[(3, 16), (11, 11), (18, 12), (11, 18), (10, 23), (9, 26)])
                    && clear(&[(6, 19), (2, 26), (17, 20), (23, 17)]) =>
            {
                Some(9)
            }
            // The Bulldog is a bullpup with a magazine behind the grip.
            74..=80
                if all(&[(2, 17), (18, 24), (20, 27), (34, 19), (56, 16), (73, 14)])
                    && clear(&[(8, 19), (26, 24), (53, 20), (69, 18)]) =>
            {
                Some(10)
            }
            64..=80
                if all(&[(3, 19), (34, 17), (39, 22), (42, 26), (50, 11), (62, 11)])
                    && clear(&[(14, 20)])
                    && (!lit(52, 19) || !lit(56, 20)) =>
            {
                Some(0)
            }
            90..=98
                if all(&[(3, 16), (20, 16), (42, 22), (64, 14), (88, 13)])
                    && clear(&[(12, 26), (57, 20), (83, 18)])
                    && !lit(-21, 16) =>
            {
                Some(1)
            }
            90..=98
                if all(&[(2, 19), (23, 24), (41, 19), (66, 13), (82, 12)])
                    && clear(&[(12, 18), (58, 19), (83, 17)]) =>
            {
                Some(2)
            }
            114..=121
                if all(&[(4, 20), (42, 10), (37, 20), (60, 10), (66, 16)])
                    && clear(&[(17, 26), (83, 17), (107, 19)]) =>
            {
                Some(3)
            }
            // The two sections of the Operator sometimes separate at the muzzle.
            83..=89
                if all(&[(-25, 23), (-28, 16), (10, 10), (29, 10), (39, 16)])
                    && clear(&[(-14, 21), (50, 18), (75, 18)]) =>
            {
                Some(3)
            }
            122..=130
                if all(&[(7, 21), (21, 20), (51, 11), (82, 11), (114, 11)])
                    && clear(&[(13, 10), (81, 21), (111, 18)]) =>
            {
                Some(4)
            }
            90..=99
                if all(&[(-24, 21), (-10, 20), (15, 11), (57, 11), (82, 11)])
                    && clear(&[(-15, 10), (50, 20), (78, 18)]) =>
            {
                Some(4)
            }
            34..=42
                if all(&[(4, 14), (14, 12), (29, 17), (34, 17), (-1, 25)])
                    && clear(&[(20, 23), (30, 26)])
                    && (!lit(49, 13) || !lit(45, 10)) =>
            {
                Some(5)
            }
            36..=45
                if all(&[(7, 15), (28, 12), (35, 14), (15, 17), (2, 24)])
                    && clear(&[(28, 17), (33, 18), (24, 24), (47, 13)]) =>
            {
                Some(6)
            }
            31..=37
                if all(&[(5, 11), (20, 11), (29, 11), (6, 20), (3, 25)])
                    && clear(&[(21, 15), (28, 16), (16, 23), (42, 13)]) =>
            {
                Some(7)
            }
            _ => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::HEIGHT;
    use super::*;

    fn paint(rgb: &mut [u8], top: usize, x: usize, y: usize) {
        let i = 3 * ((top + y) * WIDTH + x);
        rgb[i..i + 3].fill(240);
    }

    #[test]
    fn blanks_and_overlay_lines_are_unknown() {
        let tab = Tab {
            x: 48,
            row: 4,
            kill: true,
        };
        let top = 8 + 39 * tab.row;
        let mut pixels = vec![0; WIDTH * HEIGHT * 3];
        let mut votes = Votes::default();
        votes.observe(&pixels, tab);
        for x in 220..315 {
            paint(&mut pixels, top, x, 12);
            paint(&mut pixels, top, x, 19);
        }
        for _ in 0..4 {
            votes.observe(&pixels, tab);
        }
        assert_eq!(votes.result(), (None, None));
    }

    #[test]
    fn reticle_is_independent_of_the_weapon_and_display_name() {
        for (row, x) in [(0, 280), (3, 370), (4, 402)] {
            let tab = Tab {
                x: 90,
                row,
                kill: true,
            };
            let top = 8 + row * 39;
            let mut pixels = vec![0; WIDTH * HEIGHT * 3];
            for y in (8..15).chain(24..31) {
                paint(&mut pixels, top, x, y);
            }
            for side in [x - 6, x + 6] {
                for y in [13, 24] {
                    paint(&mut pixels, top, side, y);
                }
            }
            for col in (x - 11..=x - 5).chain(x + 5..=x + 11) {
                paint(&mut pixels, top, col, 19);
                paint(&mut pixels, top, col, 18);
            }
            let mut votes = Votes::default();
            for _ in 0..3 {
                votes.observe(&pixels, tab);
            }
            assert_eq!(votes.result(), (None, Some(true)));
        }
    }

    #[test]
    fn new_icons_require_grip_and_muzzle_evidence() {
        let tab = Tab { row: 0, x: 110, kill: true };
        for (name, width, details) in [
            ("Ghost", 61, &[(4,24),(7,17),(20,17),(31,13),(42,11),(55,12)][..]),
            ("Frenzy", 25, &[(3,16),(11,11),(18,12),(11,18),(10,23),(9,26)][..]),
            ("Bulldog", 77, &[(2,17),(18,24),(20,27),(34,19),(56,16),(73,14)][..]),
        ] {
            let mut rgb = vec![0; WIDTH * HEIGHT * 3];
            for x in 220..220 + width { paint(&mut rgb, 8, x, 12); }
            let mut votes = Votes::default();
            for _ in 0..3 { votes.observe(&rgb, tab); }
            assert_eq!(votes.result(), (None, None));
            for &(dx, y) in details { paint(&mut rgb, 8, 220 + dx, y); }
            for _ in 0..6 { votes.observe(&rgb, tab); }
            assert_eq!(votes.result(), (Some(name), Some(false)));
        }
    }

    #[test]
    fn receiver_alone_does_not_identify_a_weapon() {
        let mut pixels = vec![0; WIDTH * HEIGHT * 3];
        let tab = Tab {
            x: 118,
            row: 1,
            kill: true,
        };
        let top = 8 + tab.row * 39;
        for col in 257..333 {
            paint(&mut pixels, top, col, 11);
        }
        let mut votes = Votes::default();
        votes.observe(&pixels, tab);
        for (dx, y) in [(3, 19), (34, 17), (39, 22), (42, 26)] {
            paint(&mut pixels, top, 257 + dx, y);
        }
        votes.observe(&pixels, tab);
        votes.observe(&pixels, tab);
        assert_eq!(votes.result(), (None, None));
        votes.observe(&pixels, tab);
        assert_eq!(votes.result(), (Some("Vandal"), Some(false)));
    }

    #[test]
    fn ambiguous_observations_do_not_create_confident_labels() {
        let mut votes = Votes {
            frames: 6,
            heads: 2,
            ..Votes::default()
        };
        votes.weapons[0] = 3;
        votes.weapons[1] = 3;
        assert_eq!(votes.result(), (None, None));
        votes.weapons[0] = 4;
        votes.weapons[1] = 2;
        assert_eq!(votes.result(), (Some("Vandal"), None));
    }
}
