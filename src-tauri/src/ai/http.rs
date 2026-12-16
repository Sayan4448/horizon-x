//! Fournisseurs HTTP : API compatibles OpenAI (Groq, OpenRouter, Mistral, DeepSeek, xAI, LM Studio)
//! et Ollama.

use crate::{error::AppError, net};
use serde_json::{Value, json};

const CHAT_TIMEOUT: u64 = 180;

/// Message prêt à envoyer : rôle, texte, images (mime, base64).
pub struct ChatMessage {
    pub role: &'static str,
    pub text: String,
    pub images: Vec<(String, String)>,
}

fn server_error(url: &str, status: u16, body: &Value) -> AppError {
    let detail = body["error"]["message"]
        .as_str()
        .or_else(|| body["error"].as_str())
        .or_else(|| body["message"].as_str())
        .unwrap_or("réponse invalide");
    let hint = match status {
        401 | 403 => " (clé API invalide ou manquante : Paramètres › IA)",
        429 => " (limite de requêtes atteinte, réessayez plus tard)",
        _ => "",
    };
    AppError::Io(format!("{url} : HTTP {status} : {detail}{hint}"))
}

/// Erreur réseau lisible : délai dépassé ou serveur injoignable (hors ligne, serveur local arrêté).
fn transport_error(url: &str, e: &ureq::Error) -> AppError {
    let hint = match e {
        ureq::Error::Timeout(_) => "délai dépassé (timeout)",
        ureq::Error::HostNotFound | ureq::Error::ConnectionFailed => "serveur injoignable (hors ligne ?)",
        ureq::Error::Io(io) if io.kind() == std::io::ErrorKind::TimedOut => "délai dépassé (timeout)",
        ureq::Error::Io(_) => "serveur injoignable (hors ligne ?)",
        _ => "",
    };
    AppError::Io(if hint.is_empty() { format!("{url} : {e}") } else { format!("{url} : {hint} : {e}") })
}

fn send(url: &str, key: Option<&str>, body: Option<&Value>, timeout: u64) -> Result<Value, AppError> {
    let agent = net::agent(timeout);
    let mut resp = match body {
        Some(b) => {
            let mut req = agent.post(url).header("X-Title", "Horizon X").header("HTTP-Referer", "https://horizon-x.local");
            if let Some(k) = key {
                req = req.header("Authorization", &format!("Bearer {k}"));
            }
            req.send_json(b)
        }
        None => {
            let mut req = agent.get(url);
            if let Some(k) = key {
                req = req.header("Authorization", &format!("Bearer {k}"));
            }
            req.call()
        }
    }
    .map_err(|e| transport_error(url, &e))?;
    let status = resp.status().as_u16();
    let json: Value = resp.body_mut().read_json().unwrap_or(Value::Null);
    if !(200..300).contains(&status) {
        return Err(server_error(url, status, &json));
    }
    Ok(json)
}

pub fn openai_models(base: &str, key: Option<&str>) -> Result<Vec<String>, AppError> {
    let json = send(&format!("{base}/models"), key, None, 10)?;
    let mut ids: Vec<String> = json["data"].as_array().into_iter().flatten().filter_map(|m| m["id"].as_str().map(str::to_owned)).collect();
    ids.sort();
    Ok(ids)
}

pub fn openai_chat(base: &str, key: Option<&str>, model: &str, messages: &[ChatMessage]) -> Result<String, AppError> {
    let messages: Vec<Value> = messages
        .iter()
        .map(|m| {
            if m.images.is_empty() {
                json!({ "role": m.role, "content": m.text })
            } else {
                let mut parts = vec![json!({ "type": "text", "text": m.text })];
                parts.extend(m.images.iter().map(|(mime, data)| json!({ "type": "image_url", "image_url": { "url": format!("data:{mime};base64,{data}") } })));
                json!({ "role": m.role, "content": parts })
            }
        })
        .collect();
    let body = json!({ "model": model, "messages": messages, "temperature": 0.4 });
    let json = send(&format!("{base}/chat/completions"), key, Some(&body), CHAT_TIMEOUT)?;
    json["choices"][0]["message"]["content"]
        .as_str()
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| AppError::Io("réponse vide du modèle".into()))
}

/// Grok avec recherche web côté serveur xAI (API Responses, outil `web_search`). Texte seul.
pub fn xai_research(base: &str, key: &str, model: &str, messages: &[ChatMessage]) -> Result<String, AppError> {
    let input: Vec<Value> = messages.iter().map(|m| json!({ "role": m.role, "content": m.text })).collect();
    let body = json!({ "model": model, "input": input, "tools": [{ "type": "web_search" }] });
    let json = send(&format!("{base}/responses"), Some(key), Some(&body), CHAT_TIMEOUT)?;
    let text: String = json["output"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|o| o["content"].as_array().into_iter().flatten())
        .filter_map(|c| c["text"].as_str())
        .collect::<Vec<_>>()
        .join("\n");
    Some(text.trim().to_owned()).filter(|s| !s.is_empty()).ok_or_else(|| AppError::Io("réponse vide du modèle".into()))
}

pub fn ollama_models(url: &str) -> Result<Vec<String>, AppError> {
    let json = send(&format!("{url}/api/tags"), None, None, 3)?;
    Ok(json["models"].as_array().into_iter().flatten().filter_map(|m| m["name"].as_str().map(str::to_owned)).collect())
}

pub fn ollama_chat(url: &str, model: &str, messages: &[ChatMessage]) -> Result<String, AppError> {
    let messages: Vec<Value> = messages
        .iter()
        .map(|m| json!({ "role": m.role, "content": m.text, "images": m.images.iter().map(|(_, d)| d).collect::<Vec<_>>() }))
        .collect();
    let body = json!({ "model": model, "messages": messages, "stream": false });
    let json = send(&format!("{url}/api/chat"), None, Some(&body), CHAT_TIMEOUT)?;
    json["message"]["content"]
        .as_str()
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| AppError::Io("réponse vide du modèle".into()))
}

/// Télécharge un modèle Ollama (`/api/pull`) en relayant la progression ligne par ligne.
pub fn ollama_pull(url: &str, model: &str, mut on: impl FnMut(super::setup::PullProgress)) -> Result<(), AppError> {
    use std::io::BufRead;
    let endpoint = format!("{url}/api/pull");
    // Plusieurs Go à télécharger : délai large.
    let mut resp = net::agent(6 * 3600).post(&endpoint).send_json(json!({ "model": model, "stream": true })).map_err(|e| transport_error(&endpoint, &e))?;
    let status = resp.status().as_u16();
    if !(200..300).contains(&status) {
        let body: Value = resp.body_mut().read_json().unwrap_or(Value::Null);
        return Err(server_error(&endpoint, status, &body));
    }
    for line in std::io::BufReader::new(resp.body_mut().as_reader()).lines() {
        let line = line.map_err(|e| AppError::Io(format!("{endpoint} : {e}")))?;
        let Ok(v) = serde_json::from_str::<Value>(&line) else { continue };
        if let Some(err) = v["error"].as_str() {
            return Err(AppError::Io(format!("ollama pull {model} : {err}")));
        }
        on(super::setup::PullProgress { status: v["status"].as_str().unwrap_or_default().to_owned(), completed: v["completed"].as_u64(), total: v["total"].as_u64() });
    }
    Ok(())
}
