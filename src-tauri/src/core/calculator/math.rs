//! Math, unit and base conversion via `fend-core`.
//!
//! Evaluation runs in fend's preview mode (no RNG, no context mutation) with
//! a short deadline so pathological input like `10^10^10` can't freeze the UI.

use std::time::{Duration, Instant};

use fend_core::{Context, DecimalSeparatorStyle, Interrupt};

use super::units_pt;
use super::{CalcResult, Kind};

const EVAL_BUDGET: Duration = Duration::from_millis(150);

struct Deadline(Instant);

impl Interrupt for Deadline {
    fn should_interrupt(&self) -> bool {
        Instant::now() >= self.0
    }
}

fn is_ipv4_like(s: &str) -> bool {
    let parts: Vec<&str> = s.split('.').collect();
    parts.len() == 4
        && parts
            .iter()
            .all(|p| !p.is_empty() && p.len() <= 3 && p.bytes().all(|b| b.is_ascii_digit()))
}

/// URLs, paths, hosts and IPs contain digits, dots and slashes that fend would
/// happily treat as division — they are never calculations.
fn looks_like_url_or_path(q: &str) -> bool {
    let lower = q.to_ascii_lowercase();
    if lower.contains("://") || lower.starts_with("www.") || lower.starts_with("~/") {
        return true;
    }
    if q.starts_with('/') && q[1..].contains('/') {
        return true;
    }
    if q.chars().any(char::is_whitespace) {
        return false;
    }
    let host = q.split(['/', '?', '#']).next().unwrap_or(q);
    let host = match host.rsplit_once(':') {
        Some((h, port)) if !port.is_empty() && port.bytes().all(|b| b.is_ascii_digit()) => h,
        _ => host,
    };
    if host.eq_ignore_ascii_case("localhost") || is_ipv4_like(host) {
        return true;
    }
    // "github.com", "web3.io" — but not "3.14*2" or "1.5km".
    match host.rsplit_once('.') {
        Some((_, tld)) => tld.len() >= 2 && tld.bytes().all(|b| b.is_ascii_alphabetic()),
        None => false,
    }
}

/// Most launcher queries are app names; bail out before touching fend.
pub fn should_attempt(query: &str) -> bool {
    let q = query.trim();
    if q.is_empty() || looks_like_url_or_path(q) {
        return false;
    }
    if q.bytes().any(|b| b.is_ascii_digit()) {
        return true;
    }
    let lower = q.to_lowercase();
    // Digit-less but clearly math: "pi", "sqrt(", "e^2"…
    ["pi", "sqrt", "cbrt", "sin(", "cos(", "tan(", "log(", "ln("]
        .iter()
        .any(|p| lower == *p || (lower.starts_with(p) && !lower[p.len()..].starts_with(char::is_alphabetic)))
}

/// Accept Portuguese / colloquial spellings fend doesn't know.
pub fn normalize(q: &str) -> String {
    let mut s = q.trim().replace('×', "*").replace('÷', "/");
    // "km para m", "255 em hex" → fend's "to".
    for word in [" para ", " em "] {
        s = s.replace(word, " to ");
    }
    for (from, to) in [
        ("hexadecimal", "hex"),
        ("binário", "binary"),
        ("binario", "binary"),
    ] {
        s = s.replace(from, to);
    }
    // "3x4" / "3 x 4" → "3*4" (only between digits, so "0x1F" stays hex).
    let chars: Vec<char> = s.chars().collect();
    let mut out = String::with_capacity(s.len());
    for (i, &c) in chars.iter().enumerate() {
        if c == 'x' || c == 'X' {
            let prev = chars[..i].iter().rev().find(|c| !c.is_whitespace());
            let next = chars[i + 1..].iter().find(|c| !c.is_whitespace());
            let hex_prefix = i > 0 && chars[i - 1] == '0' && (i < 2 || !chars[i - 2].is_ascii_digit());
            if matches!(prev, Some(p) if p.is_ascii_digit() || *p == ')')
                && matches!(next, Some(n) if n.is_ascii_digit() || *n == '(')
                && !hex_prefix
            {
                out.push('*');
                continue;
            }
        }
        out.push(c);
    }
    out
}

/// Brazilian notation: the comma is the decimal separator when it is the last
/// separator in the query ("2,5 * 4", "1.234,56"); "1,234.56" stays English.
pub fn uses_decimal_comma(q: &str) -> bool {
    match (q.rfind(','), q.rfind('.')) {
        (Some(c), Some(d)) => c > d,
        (Some(_), None) => true,
        _ => false,
    }
}

/// Evaluate one expression, optionally configuring the fend context
/// (e.g. with an exchange-rate handler).
pub fn eval_raw(expr: &str, comma: bool, configure: impl FnOnce(&mut Context)) -> Option<String> {
    let mut ctx = Context::new();
    ctx.set_decimal_separator_style(if comma {
        DecimalSeparatorStyle::Comma
    } else {
        DecimalSeparatorStyle::Dot
    });
    configure(&mut ctx);
    let deadline = Deadline(Instant::now() + EVAL_BUDGET);
    let res = fend_core::evaluate_preview_with_interrupt(expr, &ctx, &deadline);
    let value = res.get_main_result().trim().to_string();
    (!value.is_empty()).then_some(value)
}

fn same_text(a: &str, b: &str) -> bool {
    let strip = |s: &str| s.chars().filter(|c| !c.is_whitespace()).collect::<String>();
    strip(a).eq_ignore_ascii_case(&strip(b))
}

/// Max decimals shown for approximate results ("aprox. 27,7778").
const APPROX_DECIMALS: usize = 4;

/// Brazilian presentation of a fend answer: "approx." → "aprox.",
/// approximate decimals rounded, and a comma as the decimal separator.
/// Hex/binary/octal literals are left untouched.
pub fn present(value: &str, comma_input: bool) -> String {
    let (approx, rest) = match value.trim().strip_prefix("approx.") {
        Some(r) => (true, r.trim_start()),
        None => (false, value.trim()),
    };
    let prefix = if approx { "aprox. " } else { "" };
    if ["0x", "0b", "0o"].iter().any(|p| rest.contains(p)) {
        return format!("{prefix}{rest}");
    }
    let dec = if comma_input { ',' } else { '.' };
    let chars: Vec<char> = rest.chars().collect();
    let mut out = String::with_capacity(rest.len());
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        let starts_number = c.is_ascii_digit() && (i == 0 || !chars[i - 1].is_alphanumeric());
        if !starts_number {
            out.push(c);
            i += 1;
            continue;
        }
        let start = i;
        while i < chars.len() && chars[i].is_ascii_digit() {
            i += 1;
        }
        let int_part: String = chars[start..i].iter().collect();
        if i + 1 < chars.len() && chars[i] == dec && chars[i + 1].is_ascii_digit() {
            let fs = i + 1;
            i = fs;
            while i < chars.len() && chars[i].is_ascii_digit() {
                i += 1;
            }
            let mut frac: String = chars[fs..i].iter().collect();
            if approx && frac.len() > APPROX_DECIMALS {
                let n: f64 = format!("{int_part}.{frac}").parse().unwrap_or(0.0);
                let rounded = format!("{n:.APPROX_DECIMALS$}");
                let (ip, fp) = rounded.split_once('.').unwrap_or((&rounded, ""));
                frac = fp.trim_end_matches('0').to_string();
                out.push_str(ip);
            } else {
                out.push_str(&int_part);
            }
            if !frac.is_empty() {
                out.push(',');
                out.push_str(&frac);
            }
        } else {
            out.push_str(&int_part);
        }
    }
    format!("{prefix}{out}")
}

/// fend's full (non-preview) evaluation error for `expr`, if any.
fn eval_error(expr: &str, comma: bool) -> Option<String> {
    let mut ctx = Context::new();
    ctx.set_decimal_separator_style(if comma {
        DecimalSeparatorStyle::Comma
    } else {
        DecimalSeparatorStyle::Dot
    });
    let deadline = Deadline(Instant::now() + EVAL_BUDGET);
    fend_core::evaluate_with_interrupt(expr, &mut ctx, &deadline).err()
}

pub fn evaluate(query: &str) -> Option<CalcResult> {
    if !should_attempt(query) {
        return None;
    }
    // Portuguese units ("5 quilômetros em metros") become fend's English
    // ones; the answer is translated back and the card shows what was typed.
    let translated = units_pt::translate(query);
    let expr = normalize(translated.as_deref().unwrap_or(query));
    let comma = uses_decimal_comma(&expr);
    let shown = if translated.is_some() {
        query.trim().to_string()
    } else {
        expr.clone()
    };

    // Mid-typing tolerance: "2+2+" keeps showing 4. A result equal to the
    // input ("100" → "100") is never shown.
    let mut attempt = expr.as_str();
    for _ in 0..3 {
        if let Some(value) = eval_raw(attempt, comma, |_| {}) {
            if same_text(&value, attempt) {
                return None;
            }
            let value = if translated.is_some() {
                units_pt::localize_output(&value)
            } else {
                value
            };
            let value = present(&value.replacen("aprox.", "approx.", 1), comma);
            return Some(CalcResult::new(Kind::Math, shown, value));
        }
        if eval_error(attempt, comma).is_some_and(|e| e.contains("division by zero")) {
            return Some(CalcResult::new(
                Kind::Error,
                shown,
                "Não é possível dividir por zero",
            ));
        }
        let trimmed = attempt.trim_end_matches([' ', '+', '-', '*', '/', '^', '(', ',', '.', '=']);
        if trimmed == attempt || trimmed.is_empty() {
            break;
        }
        attempt = trimmed;
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn val(q: &str) -> Option<String> {
        evaluate(q).map(|r| r.value)
    }

    #[test]
    fn brazilian_presentation() {
        assert_eq!(val("100 km/h to m/s").as_deref(), Some("aprox. 27,7778 m / s"));
        assert_eq!(val("1/3").as_deref(), Some("aprox. 0,3333"));
        assert_eq!(val("1/4").as_deref(), Some("0,25"));
        assert_eq!(val("2^0.5").as_deref(), Some("aprox. 1,4142"));
        assert_eq!(
            val("100 km por hora em metros por segundo").as_deref(),
            Some("aprox. 27,7778 metros / segundo")
        );
        assert_eq!(present("approx. 2.00001", false), "aprox. 2");
        assert_eq!(present("0x1f", false), "0x1f");
    }

    #[test]
    fn division_by_zero_explains() {
        for q in ["1/0", "5 / (2-2)", "0/0"] {
            let r = evaluate(q).unwrap();
            assert_eq!(r.kind, Kind::Error, "{q}");
            assert_eq!(r.value, "Não é possível dividir por zero");
        }
    }

    #[test]
    fn basic_math() {
        assert_eq!(val("2+2").as_deref(), Some("4"));
        assert_eq!(val("(3 + 4) * 2").as_deref(), Some("14"));
        assert_eq!(val("2^10").as_deref(), Some("1024"));
        assert_eq!(val("sqrt(16)").as_deref(), Some("4"));
    }

    #[test]
    fn multiplication_aliases() {
        assert_eq!(val("3x4").as_deref(), Some("12"));
        assert_eq!(val("3 x 4").as_deref(), Some("12"));
        assert_eq!(val("6×7").as_deref(), Some("42"));
        assert_eq!(val("10÷4").as_deref(), Some("2,5"));
    }

    #[test]
    fn hex_literal_is_not_multiplication() {
        assert_eq!(val("0x10 + 1").as_deref(), Some("0x11"));
    }

    #[test]
    fn number_bases_in_portuguese_and_english() {
        assert_eq!(val("255 to hex").as_deref(), Some("ff"));
        assert_eq!(val("255 em hexadecimal").as_deref(), Some("ff"));
        assert_eq!(val("10 em binário").as_deref(), Some("1010"));
        assert_eq!(val("0xff to decimal").as_deref(), Some("255"));
        assert_eq!(val("8 para octal").as_deref(), Some("10"));
    }

    #[test]
    fn brazilian_decimal_comma() {
        assert_eq!(val("2,5 * 4").as_deref(), Some("10"));
        assert_eq!(val("1,5 + 1").as_deref(), Some("2,5"));
        assert!(uses_decimal_comma("1.234,56"));
        assert!(!uses_decimal_comma("1,234.56"));
    }

    #[test]
    fn percentages() {
        assert_eq!(val("10% of 200").as_deref(), Some("20"));
    }

    #[test]
    fn unit_conversion_including_portuguese() {
        assert_eq!(val("5 km to m").as_deref(), Some("5000 m"));
        assert_eq!(val("5 km para m").as_deref(), Some("5000 m"));
        assert_eq!(val("1 hour em minutes").as_deref(), Some("60 minutes"));
    }

    #[test]
    fn portuguese_units_end_to_end() {
        assert_eq!(val("5 quilômetros em metros").as_deref(), Some("5000 metros"));
        assert_eq!(val("1 dia em horas").as_deref(), Some("24 horas"));
        assert_eq!(val("2 horas em minutos").as_deref(), Some("120 minutos"));
        assert_eq!(val("2 litros em mililitros").as_deref(), Some("2000 mililitros"));
        assert_eq!(val("30 graus em fahrenheit").as_deref(), Some("86 fahrenheit"));
        assert_eq!(
            val("3 colheres de sopa em colheres de chá").as_deref(),
            Some("9 colheres de chá")
        );
        assert_eq!(
            val("1 hectare em metros quadrados").as_deref(),
            Some("10000 metros²")
        );
        assert_eq!(val("2 pés em polegadas").as_deref(), Some("24 polegadas"));
        assert_eq!(val("1 ano em meses").as_deref(), Some("12 meses"));
        assert_eq!(val("10% de 200").as_deref(), Some("20"));
        assert!(val("100 km por hora em metros por segundo")
            .unwrap()
            .ends_with("metros / segundo"));
        let r = evaluate("5 quilômetros em metros").unwrap();
        assert_eq!(r.expression, "5 quilômetros em metros");
    }

    #[test]
    fn mid_typing_tolerance() {
        assert_eq!(val("2+2+").as_deref(), Some("4"));
        assert_eq!(val("(3*3").as_deref(), Some("9"));
    }

    #[test]
    fn bare_numbers_are_not_echoed() {
        assert_eq!(val("2048"), None);
        assert_eq!(val("42"), None);
    }

    #[test]
    fn app_names_are_ignored() {
        for q in [
            "firefox",
            "code",
            "spotify",
            "7zip",
            "1password",
            "pictures",
            "pinta",
        ] {
            assert_eq!(val(q), None, "{q} should not be a calculation");
        }
    }

    #[test]
    fn urls_and_paths_are_ignored() {
        for q in [
            "https://example.com/1",
            "github.com/user/repo2",
            "localhost:5173",
            "127.0.0.1",
            "/usr/bin/x11",
            "~/docs/2024",
        ] {
            assert!(!should_attempt(q), "{q} should be rejected");
        }
    }

    #[test]
    fn pathological_input_terminates() {
        let start = Instant::now();
        let _ = evaluate("10^10^10^10");
        assert!(start.elapsed() < Duration::from_secs(2));
    }

    #[test]
    fn digitless_math() {
        assert!(val("pi").is_some());
        assert!(val("pi * 2").is_some());
    }
}
