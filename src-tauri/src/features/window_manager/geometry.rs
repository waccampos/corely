//! Pure window-placement geometry (no X11): what rectangle a window should
//! occupy for each action, given the usable area of its monitor.
#![cfg_attr(not(target_os = "linux"), allow(dead_code))]

use serde::Deserialize;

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

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Action {
    LeftHalf,
    RightHalf,
    TopHalf,
    BottomHalf,
    TopLeft,
    TopRight,
    BottomLeft,
    BottomRight,
    Maximize,
    AlmostMaximize,
    Center,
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

/// Usable area: the monitor minus panels. `workareas` are the candidate
/// rectangles: per-monitor ones (Mutter's `_GTK_WORKAREAS_D<n>`) or the
/// single desktop-wide `_NET_WORKAREA`. The one overlapping the monitor the
/// most is intersected with it; with none, the whole monitor is used.
pub fn usable_area(monitor: &Rect, workareas: &[Rect]) -> Rect {
    workareas
        .iter()
        .filter_map(|w| monitor.intersect(w))
        .max_by_key(|i| i.w as u64 * i.h as u64)
        .unwrap_or(*monitor)
}

/// Grows a visible rectangle by an invisible margin (the shadow of GTK
/// client-side-decorated windows, `_GTK_FRAME_EXTENTS`).
pub fn grow(r: &Rect, e: &Extents) -> Rect {
    Rect::new(
        r.x - e.left as i32,
        r.y - e.top as i32,
        r.w + e.left + e.right,
        r.h + e.top + e.bottom,
    )
}

/// The visible part of a rectangle that includes an invisible margin.
pub fn shrink(r: &Rect, e: &Extents) -> Rect {
    Rect::new(
        r.x + e.left as i32,
        r.y + e.top as i32,
        r.w.saturating_sub(e.left + e.right).max(1),
        r.h.saturating_sub(e.top + e.bottom).max(1),
    )
}

/// Target outer rectangle (frame included) for `action`. `current` is the
/// window's current outer rectangle (used by Center).
pub fn target(action: Action, area: &Rect, current: &Rect) -> Rect {
    let (hw, hh) = (area.w / 2, area.h / 2);
    // The second half takes the odd pixel, so the halves tile exactly.
    let (rw, bh) = (area.w - hw, area.h - hh);
    let (mx, my) = (area.x + hw as i32, area.y + hh as i32);
    match action {
        Action::LeftHalf => Rect::new(area.x, area.y, hw, area.h),
        Action::RightHalf => Rect::new(mx, area.y, rw, area.h),
        Action::TopHalf => Rect::new(area.x, area.y, area.w, hh),
        Action::BottomHalf => Rect::new(area.x, my, area.w, bh),
        Action::TopLeft => Rect::new(area.x, area.y, hw, hh),
        Action::TopRight => Rect::new(mx, area.y, rw, hh),
        Action::BottomLeft => Rect::new(area.x, my, hw, bh),
        Action::BottomRight => Rect::new(mx, my, rw, bh),
        Action::Maximize => *area,
        Action::AlmostMaximize => {
            let (w, h) = (area.w * 9 / 10, area.h * 9 / 10);
            centered(area, w, h)
        }
        Action::Center => centered(area, current.w.min(area.w), current.h.min(area.h)),
    }
}

fn centered(area: &Rect, w: u32, h: u32) -> Rect {
    Rect::new(
        area.x + ((area.w - w) / 2) as i32,
        area.y + ((area.h - h) / 2) as i32,
        w,
        h,
    )
}

/// Frame extents (left, right, top, bottom) from `_NET_FRAME_EXTENTS`.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Extents {
    pub left: u32,
    pub right: u32,
    pub top: u32,
    pub bottom: u32,
}

/// `_NET_MOVERESIZE_WINDOW` with NorthWest gravity takes the frame's
/// top-left position but the *client* size, so the decorations are
/// subtracted from the outer target.
pub fn client_request(outer: &Rect, ext: &Extents) -> Rect {
    Rect::new(
        outer.x,
        outer.y,
        outer.w.saturating_sub(ext.left + ext.right).max(1),
        outer.h.saturating_sub(ext.top + ext.bottom).max(1),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    const AREA: Rect = Rect::new(0, 32, 1921, 1048); // panel on top, odd width
    const WIN: Rect = Rect::new(100, 100, 800, 600);

    #[test]
    fn halves_tile_the_area_exactly() {
        let l = target(Action::LeftHalf, &AREA, &WIN);
        let r = target(Action::RightHalf, &AREA, &WIN);
        assert_eq!(l, Rect::new(0, 32, 960, 1048));
        assert_eq!(r, Rect::new(960, 32, 961, 1048));
        assert_eq!(l.w + r.w, AREA.w);
        let t = target(Action::TopHalf, &AREA, &WIN);
        let b = target(Action::BottomHalf, &AREA, &WIN);
        assert_eq!(t.h + b.h, AREA.h);
        assert_eq!(b.y, AREA.y + t.h as i32);
    }

    #[test]
    fn quarters() {
        assert_eq!(target(Action::TopLeft, &AREA, &WIN), Rect::new(0, 32, 960, 524));
        assert_eq!(
            target(Action::BottomRight, &AREA, &WIN),
            Rect::new(960, 556, 961, 524)
        );
    }

    #[test]
    fn maximize_center_and_almost() {
        assert_eq!(target(Action::Maximize, &AREA, &WIN), AREA);
        let c = target(Action::Center, &AREA, &WIN);
        assert_eq!((c.w, c.h), (800, 600));
        assert_eq!(c.center().0, AREA.center().0);
        // A window bigger than the area is clamped.
        let big = Rect::new(0, 0, 4000, 3000);
        assert_eq!(target(Action::Center, &AREA, &big), AREA);
        let a = target(Action::AlmostMaximize, &AREA, &WIN);
        assert_eq!((a.w, a.h), (1728, 943));
        assert!(AREA.intersect(&a) == Some(a));
    }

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
    fn workarea_is_clipped_to_the_monitor() {
        let right = Rect::new(1920, 0, 2560, 1440);
        let workarea = Rect::new(0, 32, 4480, 1408); // spans both monitors
        assert_eq!(usable_area(&right, &[workarea]), Rect::new(1920, 32, 2560, 1408));
        assert_eq!(usable_area(&right, &[Rect::new(0, 0, 100, 100)]), right);
        assert_eq!(usable_area(&right, &[]), right);
    }

    #[test]
    fn per_monitor_workareas_leave_no_gap_on_the_panel_less_monitor() {
        // Mutter: top bar only on the right monitor.
        let left = Rect::new(0, 0, 1920, 1080);
        let right = Rect::new(1920, 0, 1920, 1080);
        let areas = [Rect::new(0, 0, 1920, 1080), Rect::new(1920, 32, 1920, 1048)];
        assert_eq!(usable_area(&left, &areas), left);
        assert_eq!(usable_area(&right, &areas), Rect::new(1920, 32, 1920, 1048));
    }

    #[test]
    fn csd_shadow_margin() {
        let e = Extents {
            left: 20,
            right: 20,
            top: 15,
            bottom: 25,
        };
        let visible = Rect::new(0, 32, 960, 1048);
        let x = grow(&visible, &e);
        assert_eq!(x, Rect::new(-20, 17, 1000, 1088));
        assert_eq!(shrink(&x, &e), visible);
    }

    #[test]
    fn ties_pick_the_first_monitor() {
        let a = Rect::new(0, 0, 1920, 1080);
        let b = Rect::new(1920, 0, 1920, 1080);
        assert_eq!(pick_monitor(&[a, b], &Rect::new(-5000, 0, 10, 10)), Some(a));
    }

    #[test]
    fn client_size_excludes_decorations() {
        let ext = Extents {
            left: 1,
            right: 1,
            top: 37,
            bottom: 1,
        };
        assert_eq!(
            client_request(&Rect::new(0, 32, 960, 1048), &ext),
            Rect::new(0, 32, 958, 1010)
        );
        assert_eq!(client_request(&Rect::new(0, 0, 1, 1), &ext).w, 1);
    }

    #[test]
    fn actions_deserialize_from_kebab_case() {
        let a: Action = serde_json::from_str("\"almost-maximize\"").unwrap();
        assert_eq!(a, Action::AlmostMaximize);
    }
}
