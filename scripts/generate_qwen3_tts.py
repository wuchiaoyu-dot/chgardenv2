from __future__ import annotations

import inspect
import json
import os
import re
from pathlib import Path

import soundfile as sf
import torch
from qwen_tts import Qwen3TTSModel


ROOT = Path(__file__).resolve().parents[1]
OUTPUT_DIR = Path(os.environ.get("QWEN_TTS_OUTPUT_DIR", ROOT / "public" / "assets" / "tts"))
MODEL_NAME = os.environ.get("QWEN_TTS_MODEL", "Qwen/Qwen3-TTS-12Hz-0.6B-CustomVoice")
DEVICE_MAP = os.environ.get("QWEN_TTS_DEVICE_MAP", "cuda:0" if torch.cuda.is_available() else "cpu")
DTYPE_NAME = os.environ.get("QWEN_TTS_DTYPE", "bfloat16" if torch.cuda.is_available() else "float32")
SPEAKERS = {
    "liuyuanju": os.environ.get("QWEN_TTS_LIUYUANJU_SPEAKER", "Serena"),
    "shiyuzhe": os.environ.get("QWEN_TTS_SHIYUZHE_SPEAKER", "Dylan"),
}
INSTRUCTS = {
    "liuyuanju": os.environ.get("QWEN_TTS_LIUYUANJU_INSTRUCT", "自然清晰，语速略快，有电影旁白感。"),
    "shiyuzhe": os.environ.get("QWEN_TTS_SHIYUZHE_INSTRUCT", "自然清晰，语速略快，有电影旁白感。"),
}
SCRIPTS = {
    "liuyuanju": ROOT / "src" / "data" / "editmatch" / "editmatch_juzhu.json",
    "shiyuzhe": ROOT / "src" / "data" / "editmatch" / "editmatch_gongjiang.json",
}


def clean_text(text: str) -> str:
    return re.sub(r"\s+", " ", text.replace("「", "").replace("」", "").replace("《", "").replace("》", "").replace("——", "，")).strip()


def synthesize(model: Qwen3TTSModel, text: str, speaker: str, instruct: str):
    params = inspect.signature(model.generate_custom_voice).parameters
    accepts_kwargs = any(item.kind == inspect.Parameter.VAR_KEYWORD for item in params.values())
    allows = lambda name: accepts_kwargs or name in params
    kwargs = {}
    if allows("text"):
        kwargs["text"] = text
    if allows("language"):
        kwargs["language"] = "Chinese"
    if allows("speaker"):
        kwargs["speaker"] = speaker
    if allows("instruct"):
        kwargs["instruct"] = instruct
    if "text" in kwargs:
        wavs, sample_rate = model.generate_custom_voice(**kwargs)
    else:
        wavs, sample_rate = model.generate_custom_voice(text, **kwargs)
    return wavs[0], sample_rate


def main() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    load_kwargs = {
        "device_map": DEVICE_MAP,
        "dtype": getattr(torch, DTYPE_NAME),
    }
    attn_implementation = os.environ.get("QWEN_TTS_ATTN")
    if attn_implementation:
        load_kwargs["attn_implementation"] = attn_implementation
    model = Qwen3TTSModel.from_pretrained(MODEL_NAME, **load_kwargs)

    for script_id, source in SCRIPTS.items():
        data = json.loads(source.read_text(encoding="utf-8"))
        speaker = SPEAKERS[script_id]
        instruct = INSTRUCTS[script_id]
        for act in data["acts"]:
            act_no = int(act["act"])
            text = clean_text(act["caption"])
            wav, sample_rate = synthesize(model, text, speaker, instruct)
            output = OUTPUT_DIR / f"{script_id}_act{act_no}.wav"
            sf.write(output, wav, sample_rate)
            print(f"generated {output} speaker={speaker} sample_rate={sample_rate}")


if __name__ == "__main__":
    main()
