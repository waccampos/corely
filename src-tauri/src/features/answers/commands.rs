//! Tauri command that answers what was typed.

use chrono::Local;
use tauri::State;

use super::currency::CurrencyState;
use super::{currency, evaluate, Answer, Env};

#[tauri::command]
pub async fn get_answer(query: String, state: State<'_, CurrencyState>) -> Result<Option<Answer>, String> {
    let snapshot = state.snapshot();
    if currency::rewrite(&query, snapshot.as_deref().map(|s| &s.rates)).is_some() {
        // Always try for current rates; falls back to the cached ones.
        state.ensure_fresh().await;
    }
    let env = Env {
        now: Local::now().fixed_offset(),
        rates: state.snapshot(),
    };
    Ok(evaluate(&query, &env))
}
