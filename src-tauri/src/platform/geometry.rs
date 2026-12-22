//! Rectangles in physical screen pixels, and picking a monitor.
#![cfg_attr(not(target_os = "linux"), allow(dead_code))]

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub w: u32,
    pub h: u32,
}

impl Rect {
    pub const fn new(x: i32, y: i32, w: u32, h: u32) -> Self {
        Self { x, y, w, h }
    }
    fn right(&self) -> i32 {
        self.x + self.w as i32
    }
    fn bottom(&self) -> i32 {
        self.y + self.h as i32
    }
    pub fn center(&self) -> (i32, i32) {
        (self.x + self.w as i32 / 2, self.y + self.h as i32 / 2)
    }
    pub fn contains(&self, (px, py): (i32, i32)) -> bool {
        px >= self.x && px < self.right() && py >= self.y && py < self.bottom()
    }
    pub fn intersect(&self, o: &Rect) -> Option<Rect> {
        let x = self.x.max(o.x);
        let y = self.y.max(o.y);
        let r = self.right().min(o.right());
        let b = self.bottom().min(o.bottom());
        (r > x && b > y).then(|| Rect::new(x, y, (r - x) as u32, (b - y) as u32))
    }
    fn overlap_area(&self, o: &Rect) -> u64 {
        self.intersect(o).map_or(0, |i| i.w as u64 * i.h as u64)
    }
}

/// Frame extents (left, right, top, bottom) from `_NET_FRAME_EXTENTS`.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Extents {
    pub left: u32,
    pub right: u32,
    pub top: u32,
    pub bottom: u32,
}

/// The monitor holding most of the window (or its center); on a tie
/// (e.g. an off-screen window) the first one.
pub fn pick_monitor(monitors: &[Rect], window: &Rect) -> Option<Rect> {
    let key = |m: &Rect| (m.overlap_area(window), m.contains(window.center()) as u8);
    let mut best: Option<Rect> = None;
    for m in monitors {
        if best.is_none_or(|b| key(m) > key(&b)) {
            best = Some(*m);
        }
    }
    best
}

#[cfg(test)]
mod tests {
    use super::*;

    const WIN: Rect = Rect::new(100, 100, 800, 600);

    #[test]
    fn picks_the_monitor_with_most_of_the_window() {
        let left = Rect::new(0, 0, 1920, 1080);
        let right = Rect::new(1920, 0, 2560, 1440);
        assert_eq!(
            pick_monitor(&[left, right], &Rect::new(1800, 100, 800, 600)),
            Some(right)
        );
        assert_eq!(
            pick_monitor(&[left, right], &Rect::new(1500, 100, 800, 600)),
            Some(left)
        );
        // Off-screen window: still returns a monitor.
        assert!(pick_monitor(&[left, right], &Rect::new(-5000, 0, 10, 10)).is_some());
        assert_eq!(pick_monitor(&[], &WIN), None);
    }

    #[test]
    fn ties_pick_the_first_monitor() {
        let a = Rect::new(0, 0, 1920, 1080);
        let b = Rect::new(1920, 0, 1920, 1080);
        assert_eq!(pick_monitor(&[a, b], &Rect::new(-5000, 0, 10, 10)), Some(a));
    }
}
