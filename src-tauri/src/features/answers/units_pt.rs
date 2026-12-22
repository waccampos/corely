//! Portuguese unit names for the math engine.
//!
//! fend only knows English units, so `5 quilômetros em metros` is rewritten
//! to `5 kilometers em meters` on the way in, and `5000 meters` is turned
//! back into `5000 metros` on the way out.

use crate::shared::text::fold;

/// (pt singular, pt plural, en singular, en plural). The first row for an
/// English unit is the one used when translating results back.
const UNITS: &[(&str, &str, &str, &str)] = &[
    ("metro", "metros", "meter", "meters"),
    ("quilômetro", "quilômetros", "kilometer", "kilometers"),
    ("centímetro", "centímetros", "centimeter", "centimeters"),
    ("milímetro", "milímetros", "millimeter", "millimeters"),
    ("milha", "milhas", "mile", "miles"),
    ("pé", "pés", "foot", "feet"),
    ("polegada", "polegadas", "inch", "inches"),
    ("jarda", "jardas", "yard", "yards"),
    ("quilograma", "quilogramas", "kilogram", "kilograms"),
    ("quilo", "quilos", "kilogram", "kilograms"),
    ("grama", "gramas", "gram", "grams"),
    ("miligrama", "miligramas", "milligram", "milligrams"),
    ("tonelada", "toneladas", "tonne", "tonnes"),
    ("libra", "libras", "pound", "pounds"),
    ("onça", "onças", "ounce", "ounces"),
    ("litro", "litros", "liter", "liters"),
    ("mililitro", "mililitros", "milliliter", "milliliters"),
    ("xícara", "xícaras", "cup", "cups"),
    ("galão", "galões", "gallon", "gallons"),
    ("segundo", "segundos", "second", "seconds"),
    ("minuto", "minutos", "minute", "minutes"),
    ("hora", "horas", "hour", "hours"),
    ("dia", "dias", "day", "days"),
    ("semana", "semanas", "week", "weeks"),
    ("mês", "meses", "month", "months"),
    ("ano", "anos", "year", "years"),
    ("hectare", "hectares", "hectare", "hectares"),
    ("caloria", "calorias", "calorie", "calories"),
    ("radiano", "radianos", "radian", "radians"),
    ("grau", "graus", "degree", "degrees"),
];

/// Units only reachable through phrases, translated back on output.
const PHRASE_UNITS: &[(&str, &str, &str, &str)] = &[
    ("colher de sopa", "colheres de sopa", "tablespoon", "tablespoons"),
    ("colher de chá", "colheres de chá", "teaspoon", "teaspoons"),
];

fn is_word(s: &str) -> bool {
    s.chars().next().is_some_and(char::is_alphabetic)
}

/// Alternating runs of letters and non-letters: "5km/h" → ["5", "km", "/", "h"].
fn segments(q: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for c in q.chars() {
        match out.last_mut() {
            Some(last) if is_word(last) == c.is_alphabetic() => last.push(c),
            _ => out.push(c.to_string()),
        }
    }
    out
}

fn unit_en(folded: &str) -> Option<&'static str> {
    UNITS
        .iter()
        .find(|(s, p, _, _)| fold(s) == folded || fold(p) == folded)
        .map(|(_, _, _, en)| *en)
}

/// Rewrites Portuguese unit names into fend's English ones. Returns `None`
/// when nothing needed translating.
pub fn translate(q: &str) -> Option<String> {
    let segs = segments(q);
    let folded: Vec<String> = segs.iter().map(|s| fold(s)).collect();
    // Index of the word right after `i`, if only spaces separate them.
    let next_word = |i: usize| -> Option<usize> {
        (i + 2 < segs.len() && segs[i + 1].trim().is_empty() && is_word(&segs[i + 2])).then_some(i + 2)
    };
    let angle = folded.iter().any(|w| w.starts_with("radian"));

    let mut out = String::with_capacity(q.len() + 16);
    let mut changed = false;
    let mut i = 0;
    while i < segs.len() {
        if !is_word(&segs[i]) {
            out.push_str(&segs[i]);
            i += 1;
            continue;
        }
        let f = folded[i].as_str();
        let next = next_word(i).map(|j| (j, folded[j].as_str()));

        // "colher(es) de sopa/chá"
        if matches!(f, "colher" | "colheres") {
            if let Some((j, "de")) = next {
                if let Some(k) = next_word(j) {
                    let en = match folded[k].as_str() {
                        "sopa" => Some("tablespoons"),
                        "cha" => Some("teaspoons"),
                        _ => None,
                    };
                    if let Some(en) = en {
                        out.push_str(en);
                        changed = true;
                        i = k + 1;
                        continue;
                    }
                }
            }
        }

        // "30 graus (celsius)" — in Brazil bare "graus" means temperature,
        // unless radians are involved.
        if matches!(f, "grau" | "graus") {
            let scale = match next {
                Some((j, "celsius" | "c")) => Some((j, "celsius")),
                Some((j, "fahrenheit" | "f")) => Some((j, "fahrenheit")),
                Some((j, "kelvin" | "k")) => Some((j, "kelvin")),
                _ => None,
            };
            let (end, en) = scale.unwrap_or((i, if angle { "degrees" } else { "celsius" }));
            out.push_str(en);
            changed = true;
            i = end + 1;
            continue;
        }

        if let Some(en) = unit_en(f) {
            // "metros quadrados" / "metros cúbicos"
            match next {
                Some((j, "quadrado" | "quadrados")) => {
                    out.push_str(&format!("square {en}"));
                    i = j + 1;
                }
                Some((j, "cubico" | "cubicos")) => {
                    out.push_str(&format!("cubic {en}"));
                    i = j + 1;
                }
                _ => {
                    out.push_str(en);
                    i += 1;
                }
            }
            changed = true;
            continue;
        }

        match f {
            "por" => {
                out.push_str("per");
                changed = true;
            }
            // "10% de 200"
            "de" if out.trim_end().ends_with('%') => {
                out.push_str("of");
                changed = true;
            }
            _ => out.push_str(&segs[i]),
        }
        i += 1;
    }
    changed.then_some(out)
}

/// Turns fend's English output back into Portuguese:
/// `approx. 107.64 feet^2` → `aprox. 107.64 pés²`.
pub fn localize_output(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for seg in segments(s) {
        if !is_word(&seg) {
            out.push_str(&seg.replace("^2", "²").replace("^3", "³"));
            continue;
        }
        let pt = UNITS.iter().chain(PHRASE_UNITS).find_map(|(ps, pp, es, ep)| {
            if seg == *ep {
                Some(*pp)
            } else if seg == *es {
                Some(*ps)
            } else {
                None
            }
        });
        match (pt, seg.as_str()) {
            (Some(pt), _) => out.push_str(pt),
            (None, "approx") => out.push_str("aprox"),
            _ => out.push_str(&seg),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn translates_words_and_phrases() {
        assert_eq!(
            translate("5 quilômetros em metros").as_deref(),
            Some("5 kilometers em meters")
        );
        assert_eq!(
            translate("2 colheres de sopa em colher de chá").as_deref(),
            Some("2 tablespoons em teaspoons")
        );
        assert_eq!(
            translate("30 graus em fahrenheit").as_deref(),
            Some("30 celsius em fahrenheit")
        );
        assert_eq!(
            translate("86 graus f em celsius").as_deref(),
            Some("86 fahrenheit em celsius")
        );
        assert_eq!(
            translate("90 graus em radianos").as_deref(),
            Some("90 degrees em radians")
        );
        assert_eq!(
            translate("10 metros quadrados em pés quadrados").as_deref(),
            Some("10 square meters em square feet")
        );
        assert_eq!(translate("100 km por hora").as_deref(), Some("100 km per hours"));
        assert_eq!(translate("10% de 200").as_deref(), Some("10% of 200"));
    }

    #[test]
    fn leaves_english_and_math_alone() {
        for q in ["5 km to m", "2+2", "1 hour em minutes", "255 em hex", "de 2 a 3"] {
            assert_eq!(translate(q), None, "{q}");
        }
    }

    #[test]
    fn localizes_results() {
        assert_eq!(localize_output("5000 meters"), "5000 metros");
        assert_eq!(localize_output("1 meter"), "1 metro");
        assert_eq!(
            localize_output("approx. 107.639104168 feet^2"),
            "aprox. 107.639104168 pés²"
        );
        assert_eq!(
            localize_output("approx. 27.78 meters / second"),
            "aprox. 27.78 metros / segundo"
        );
        assert_eq!(localize_output("9 teaspoons"), "9 colheres de chá");
        assert_eq!(localize_output("86 fahrenheit"), "86 fahrenheit");
    }
}
