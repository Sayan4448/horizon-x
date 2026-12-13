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
    .map_err(|e| AppError::Io(format!("{url} : {e}")))?;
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
