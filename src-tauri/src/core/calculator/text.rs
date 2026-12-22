//! Small text helpers shared by the calculator handlers.

/// Lowercase and strip Portuguese accents, collapsing runs of whitespace:
/// `"  Amanhã  +  2 Dias"` → `"amanha + 2 dias"`.
pub fn fold(s: &str) -> String {
    let lowered: String = s
        .to_lowercase()
        .chars()
        .map(|c| match c {
            'á' | 'à' | 'â' | 'ã' | 'ä' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'í' | 'ì' | 'î' | 'ï' => 'i',
            'ó' | 'ò' | 'ô' | 'õ' | 'ö' => 'o',
            'ú' | 'ù' | 'û' | 'ü' => 'u',
            'ç' => 'c',
            c => c,
        })
        .collect();
    lowered.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Returns the rest of `s` after the first matching prefix.
pub fn strip_any_prefix<'a>(s: &'a str, prefixes: &[&str]) -> Option<&'a str> {
    prefixes.iter().find_map(|p| s.strip_prefix(p))
}

/// `1234567.891` → `"1.234.567,89"` (comma style) or `"1,234,567.89"`.
pub fn format_number(value: f64, decimals: usize, comma_decimal: bool) -> String {
    let raw = format!("{:.*}", decimals, value.abs());
    let (int_part, frac_part) = raw.split_once('.').unwrap_or((&raw, ""));
    let (group, dec) = if comma_decimal { ('.', ',') } else { (',', '.') };
    let mut grouped = String::new();
    for (i, ch) in int_part.chars().enumerate() {
        if i > 0 && (int_part.len() - i) % 3 == 0 {
            grouped.push(group);
        }
        grouped.push(ch);
    }
    let sign = if value < 0.0 && value.abs() >= 0.5 * 10f64.powi(-(decimals as i32)) {
        "-"
    } else {
        ""
    };
    if frac_part.is_empty() {
        format!("{sign}{grouped}")
    } else {
        format!("{sign}{grouped}{dec}{frac_part}")
    }
}

pub fn plural(n: i64, singular: &str, plural: &str) -> String {
    if n.abs() == 1 {
        format!("{n} {singular}")
    } else {
        format!("{n} {plural}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn folds_accents_case_and_spaces() {
        assert_eq!(fold("  Amanhã  +  2 Dias"), "amanha + 2 dias");
        assert_eq!(fold("SÃO PAULO"), "sao paulo");
    }

    #[test]
    fn formats_numbers_in_both_styles() {
        assert_eq!(format_number(1234567.891, 2, true), "1.234.567,89");
        assert_eq!(format_number(1234567.891, 2, false), "1,234,567.89");
        assert_eq!(format_number(-5.5, 2, true), "-5,50");
        assert_eq!(format_number(999.0, 0, true), "999");
        assert_eq!(format_number(-0.001, 2, false), "0.00");
    }
}
