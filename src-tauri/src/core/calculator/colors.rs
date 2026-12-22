//! Color conversion: `#ff8800` → rgb, `rgb(…)` → hex, `hsl(…)` → hex.

use super::{CalcResult, Kind};

#[derive(Debug, Clone, Copy, PartialEq)]
struct Rgba {
    r: u8,
    g: u8,
    b: u8,
    a: Option<f64>,
}

impl Rgba {
    fn hex(&self) -> String {
        let base = format!("#{:02x}{:02x}{:02x}", self.r, self.g, self.b);
        match self.a {
            Some(a) => format!("{base}{:02x}", (a * 255.0).round() as u8),
            None => base,
        }
    }

    fn rgb(&self) -> String {
        match self.a {
            Some(a) => format!("rgba({}, {}, {}, {})", self.r, self.g, self.b, trim_float(a)),
            None => format!("rgb({}, {}, {})", self.r, self.g, self.b),
        }
    }

    fn hsl(&self) -> String {
        let (h, s, l) = rgb_to_hsl(self.r, self.g, self.b);
        match self.a {
            Some(a) => format!("hsla({h}, {s}%, {l}%, {})", trim_float(a)),
            None => format!("hsl({h}, {s}%, {l}%)"),
        }
    }
}

fn trim_float(v: f64) -> String {
    let s = format!("{v:.2}");
    s.trim_end_matches('0').trim_end_matches('.').to_string()
}

fn rgb_to_hsl(r: u8, g: u8, b: u8) -> (i64, i64, i64) {
    let (r, g, b) = (r as f64 / 255.0, g as f64 / 255.0, b as f64 / 255.0);
    let max = r.max(g).max(b);
    let min = r.min(g).min(b);
    let l = (max + min) / 2.0;
    let d = max - min;
    let (h, s) = if d == 0.0 {
        (0.0, 0.0)
    } else {
        let s = d / (1.0 - (2.0 * l - 1.0).abs());
        let h = if max == r {
            60.0 * (((g - b) / d).rem_euclid(6.0))
        } else if max == g {
            60.0 * ((b - r) / d + 2.0)
        } else {
            60.0 * ((r - g) / d + 4.0)
        };
        (h, s)
    };
    (
        h.round() as i64 % 360,
        (s * 100.0).round() as i64,
        (l * 100.0).round() as i64,
    )
}

fn hsl_to_rgb(h: f64, s: f64, l: f64) -> (u8, u8, u8) {
    let c = (1.0 - (2.0 * l - 1.0).abs()) * s;
    let hp = h.rem_euclid(360.0) / 60.0;
    let x = c * (1.0 - (hp % 2.0 - 1.0).abs());
    let (r, g, b) = match hp as u32 {
        0 => (c, x, 0.0),
        1 => (x, c, 0.0),
        2 => (0.0, c, x),
        3 => (0.0, x, c),
        4 => (x, 0.0, c),
        _ => (c, 0.0, x),
    };
    let m = l - c / 2.0;
    let to = |v: f64| ((v + m) * 255.0).round().clamp(0.0, 255.0) as u8;
    (to(r), to(g), to(b))
}

fn parse_hex(s: &str) -> Option<Rgba> {
    let h = s.strip_prefix('#')?;
    if !h.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let expanded: String = match h.len() {
        3 | 4 => h.chars().flat_map(|c| [c, c]).collect(),
        6 | 8 => h.to_string(),
        _ => return None,
    };
    let byte = |i: usize| u8::from_str_radix(&expanded[i..i + 2], 16).ok();
    Some(Rgba {
        r: byte(0)?,
        g: byte(2)?,
        b: byte(4)?,
        a: if expanded.len() == 8 {
            Some(byte(6)? as f64 / 255.0)
        } else {
            None
        },
    })
}

/// "rgb(255, 0, 0)" / "hsl(120 50% 50%)" → (name, args).
fn parse_call(s: &str) -> Option<(String, Vec<f64>)> {
    let s = s.trim().to_ascii_lowercase();
    let (name, rest) = s.split_once('(')?;
    let args = rest.strip_suffix(')').unwrap_or(rest);
    let values: Option<Vec<f64>> = args
        .split([',', ' ', '/'])
        .filter(|p| !p.is_empty())
        .map(|p| {
            let p = p.trim_end_matches(['%']).trim_end_matches("deg");
            p.parse::<f64>().ok()
        })
        .collect();
    Some((name.trim().to_string(), values?))
}

fn alpha(args: &[f64]) -> Option<Option<f64>> {
    match args.get(3) {
        None => Some(None),
        Some(a) if (0.0..=1.0).contains(a) => Some(Some(*a)),
        Some(a) if (0.0..=100.0).contains(a) => Some(Some(a / 100.0)),
        _ => None,
    }
}

fn parse_rgb(s: &str) -> Option<Rgba> {
    let (name, args) = parse_call(s)?;
    if !matches!(name.as_str(), "rgb" | "rgba") || !(3..=4).contains(&args.len()) {
        return None;
    }
    let ch = |v: f64| (0.0..=255.0).contains(&v).then_some(v.round() as u8);
    Some(Rgba {
        r: ch(args[0])?,
        g: ch(args[1])?,
        b: ch(args[2])?,
        a: alpha(&args)?,
    })
}

fn parse_hsl(s: &str) -> Option<Rgba> {
    let (name, args) = parse_call(s)?;
    if !matches!(name.as_str(), "hsl" | "hsla") || !(3..=4).contains(&args.len()) {
        return None;
    }
    let pct = |v: f64| (0.0..=100.0).contains(&v).then_some(v / 100.0);
    let (r, g, b) = hsl_to_rgb(args[0], pct(args[1])?, pct(args[2])?);
    Some(Rgba {
        r,
        g,
        b,
        a: alpha(&args)?,
    })
}

pub fn evaluate(query: &str) -> Option<CalcResult> {
    let q = query.trim();
    let (color, value, detail) = if let Some(c) = parse_hex(q) {
        (c, c.rgb(), c.hsl())
    } else if let Some(c) = parse_rgb(q) {
        (c, c.hex(), c.hsl())
    } else if let Some(c) = parse_hsl(q) {
        (c, c.hex(), c.rgb())
    } else {
        return None;
    };
    let mut r = CalcResult::new(Kind::Color, q, value).with_detail(detail);
    r.color = Some(color.hex());
    Some(r)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn eval(q: &str) -> Option<(String, String, String)> {
        evaluate(q).map(|r| (r.value, r.detail.unwrap(), r.color.unwrap()))
    }

    #[test]
    fn hex_to_rgb_and_hsl() {
        assert_eq!(
            eval("#ff8800"),
            Some((
                "rgb(255, 136, 0)".into(),
                "hsl(32, 100%, 50%)".into(),
                "#ff8800".into()
            ))
        );
        assert_eq!(eval("#FFF").unwrap().0, "rgb(255, 255, 255)");
        assert_eq!(eval("#00000080").unwrap().0, "rgba(0, 0, 0, 0.5)");
    }

    #[test]
    fn rgb_to_hex() {
        assert_eq!(eval("rgb(255, 0, 0)").unwrap().0, "#ff0000");
        assert_eq!(eval("rgb(0 128 255)").unwrap().0, "#0080ff");
        assert_eq!(eval("rgba(0,0,0,0.5)").unwrap().0, "#00000080");
    }

    #[test]
    fn hsl_to_hex() {
        assert_eq!(eval("hsl(120, 100%, 50%)").unwrap().0, "#00ff00");
        assert_eq!(eval("hsl(32 100% 50%)").unwrap().2, "#ff8800");
    }

    #[test]
    fn rejects_non_colors() {
        for q in [
            "#",
            "#ggg",
            "#12345",
            "rgb(300, 0, 0)",
            "hsl(0, 150%, 50%)",
            "rgb",
            "firefox",
            "#tag",
        ] {
            assert_eq!(eval(q), None, "{q}");
        }
    }
}
