"""Coach advice written by Claude (issue #15, phase 4), optional.

Only the numbers of the diagnosis are sent (score, skills, problems with the lyrics lines where they
happen, the history of the same song): never the audio. Without ANTHROPIC_API_KEY the feature is
off and the regular rule-based diagnosis is the advice.
"""
from __future__ import annotations

import json
import logging
import os
from datetime import datetime, timezone

log = logging.getLogger("karaoke.coach")

MODEL = "claude-opus-5-5"
SYSTEM = """Você é um professor de canto experiente, caloroso e direto, falando português do Brasil.
Você recebe só os números da análise automática de uma gravação do aluno (não o áudio), comparada
com a voz do cantor original da música. Escreva o feedback como numa aula particular:

1. Uma frase reconhecendo algo concreto que melhorou ou que já está bom (use os números).
2. As 2 ou 3 prioridades, da mais importante para a menos, cada uma com: o que acontece e onde
   (cite o verso entre aspas), por que acontece (causa técnica provável) e um exercício concreto
   de poucos minutos.
3. Uma meta mensurável para a próxima gravação (ex.: "afinação acima de 80 no refrão").

Regras: no máximo 200 palavras; não invente o que não está nos dados; "cents" são centésimos de
semitom; atraso positivo é entrar depois do original; cantar uma oitava abaixo não é erro. Não
faça diagnóstico médico; se houver sinais de esforço no limite da extensão, recomende descansar
e procurar um professor ou fonoaudiólogo. Responda só com o texto do feedback, em parágrafos curtos
ou itens, sem títulos."""

KEEP = ("score", "skills", "sung", "notes_total", "notes_missed", "octave", "timing_bias_ms", "range")


def configured() -> bool:
    return bool(os.getenv("ANTHROPIC_API_KEY", "").strip())


def payload(metrics: dict, song_title: str, history: list[int], speed: float) -> dict:
    """The compact, audio-free summary sent to the model."""
    phrases = {p["index"]: p for p in metrics.get("phrases", [])}
    problems = []
    for p in metrics.get("problems", [])[:5]:
        problems.append({
            **{k: p[k] for k in ("kind", "points", "notes", "cents", "ms", "words") if p.get(k) is not None},
            "versos": [phrases[i]["text"] for i in p.get("phrases", []) if i in phrases][:3],
        })
    worst = sorted((p for p in phrases.values() if p.get("score") is not None), key=lambda p: p["score"])[:4]
    return {
        "musica": song_title,
        "velocidade": speed,
        **{k: metrics.get(k) for k in KEEP},
        "problemas": problems,
        "frases_mais_fracas": [{"verso": p["text"], "nota": p["score"], "causa": p.get("cause")} for p in worst],
        "diccao": {"clareza": metrics["diction"]["clarity"], "palavras": [w["word"] for w in metrics["diction"]["unclear"][:6]]} if metrics.get("diction") else None,
        "notas_anteriores_desta_musica": history[-6:],
    }


def ask_claude(data: dict, client=None) -> dict:  # noqa: ANN001
    """One request; returns {"text", "model"}. Raises RuntimeError with a user-facing message."""
    import anthropic

    client = client or anthropic.Anthropic()
    try:
        response = client.beta.messages.create(
            model=MODEL,
            max_tokens=16000,
            system=SYSTEM,
            output_config={"effort": "medium"},
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",  # a refused request is retried on another model in the same call
            messages=[{"role": "user", "content": "Dados da gravação:\n" + json.dumps(data, ensure_ascii=False)}],
        )
    except anthropic.AuthenticationError as exc:
        raise RuntimeError("Chave da Anthropic inválida (ANTHROPIC_API_KEY).") from exc
    except anthropic.RateLimitError as exc:
        raise RuntimeError("Limite de uso da Anthropic atingido. Tente de novo em alguns minutos.") from exc
    except anthropic.APIStatusError as exc:
        raise RuntimeError(f"A Anthropic respondeu com erro ({exc.status_code}).") from exc
    except anthropic.APIConnectionError as exc:
        raise RuntimeError("Sem conexão com a Anthropic.") from exc
    if response.stop_reason == "refusal":
        raise RuntimeError("O modelo não respondeu a este pedido.")
    text = "".join(b.text for b in response.content if b.type == "text").strip()
    if not text:
        raise RuntimeError("O modelo não devolveu texto.")
    return {"text": text, "model": response.model, "at": datetime.now(timezone.utc).isoformat()}
