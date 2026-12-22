//! Text matching shared by the launcher and the calculator.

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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn folds_accents_case_and_spaces() {
        assert_eq!(fold("  Amanhã  +  2 Dias"), "amanha + 2 dias");
        assert_eq!(fold("SÃO PAULO"), "sao paulo");
    }
}
