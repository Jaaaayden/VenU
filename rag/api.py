from __future__ import annotations

import hmac
import os
import threading
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Header, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field

from rag.core import (
    build_conversation_messages,
    create_volunteer_system_prompt,
    database_venue_id,
    format_embedding,
    limit_reply,
)

RAG_DIR = Path(__file__).resolve().parent
load_dotenv(RAG_DIR / ".env")

class APIModel(BaseModel):
    model_config = ConfigDict(extra="ignore")


class ChatTurn(APIModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=1000)
    language: str | None = Field(default=None, max_length=12)


class VisitorContext(APIModel):
    name: str = Field(default="", max_length=40)
    language: str = Field(min_length=2, max_length=12, pattern=r"^[a-zA-Z0-9-]+$")


class VenueContext(APIModel):
    id: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=120)
    spot_id: str | None = Field(default=None, max_length=80)


class AssistanceContext(APIModel):
    categories: list[str] = Field(min_length=1, max_length=6)
    note: str = Field(default="", max_length=500)


class VolunteerContext(APIModel):
    name: str = Field(min_length=1, max_length=80)
    gender: str | None = Field(default=None, max_length=40)
    age_band: str | None = Field(default=None, max_length=40)
    languages: list[str] = Field(default_factory=list, max_length=16)
    best_assistance_areas: list[str] = Field(default_factory=list, max_length=16)


class ChatContext(APIModel):
    visitor: VisitorContext
    venue: VenueContext
    assistance: AssistanceContext
    volunteer: VolunteerContext


class ChatRequest(APIModel):
    message: str = Field(min_length=1, max_length=1000)
    message_language: str | None = Field(default=None, max_length=12, pattern=r"^[a-zA-Z0-9-]+$")
    history: list[ChatTurn] = Field(default_factory=list, max_length=16)
    context: ChatContext


class ChatResponse(BaseModel):
    reply: str
    language: str


def require_api_key(authorization: str | None = Header(default=None)) -> None:
    expected = os.getenv("VOLUNTEER_RAG_API_KEY", "").strip()
    if not expected:
        raise HTTPException(status_code=503, detail="RAG API authentication is not configured")
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="A bearer token is required")
    supplied = authorization.removeprefix("Bearer ").strip()
    if not hmac.compare_digest(supplied, expected):
        raise HTTPException(status_code=401, detail="Invalid bearer token")


class VolunteerRAG:
    def __init__(self, *, torch, embedder, tokenizer, language_model, supabase):
        self.torch = torch
        self.embedder = embedder
        self.tokenizer = tokenizer
        self.language_model = language_model
        self.supabase = supabase
        self.generation_lock = threading.Lock()

    @classmethod
    def from_environment(cls) -> "VolunteerRAG":
        model_path_value = os.getenv("QWEN_MODEL_PATH", "").strip()
        if not model_path_value:
            raise RuntimeError("QWEN_MODEL_PATH must point to a complete local Qwen3 model snapshot")
        model_path = Path(model_path_value).expanduser().resolve()
        if not model_path.is_dir() or not (model_path / "config.json").is_file():
            raise RuntimeError(
                "QWEN_MODEL_PATH must contain config.json, tokenizer files, and every model shard"
            )

        for index_name in ("model.safetensors.index.json", "pytorch_model.bin.index.json"):
            index_path = model_path / index_name
            if not index_path.is_file():
                continue
            import json

            index = json.loads(index_path.read_text(encoding="utf-8"))
            missing = sorted({
                shard
                for shard in index.get("weight_map", {}).values()
                if not (model_path / shard).is_file()
            })
            if missing:
                raise RuntimeError(f"Qwen3 checkpoint is incomplete; missing shards: {', '.join(missing)}")

        supabase_url = os.getenv("SUPABASE_URL", "").strip()
        service_role_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
        if not supabase_url or not service_role_key:
            raise RuntimeError("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required")
        if not os.getenv("VOLUNTEER_RAG_API_KEY", "").strip():
            raise RuntimeError("VOLUNTEER_RAG_API_KEY is required")

        import torch
        from FlagEmbedding import BGEM3FlagModel
        from supabase import create_client
        from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig

        if not torch.cuda.is_available():
            raise RuntimeError("The notebook's 4-bit Qwen3 serving path requires a CUDA GPU")

        quantization_config = BitsAndBytesConfig(
            load_in_4bit=True,
            bnb_4bit_quant_type="nf4",
            bnb_4bit_compute_dtype=torch.float16,
            bnb_4bit_use_double_quant=True,
        )
        tokenizer = AutoTokenizer.from_pretrained(
            str(model_path),
            local_files_only=True,
        )
        language_model = AutoModelForCausalLM.from_pretrained(
            str(model_path),
            quantization_config=quantization_config,
            device_map="auto",
            torch_dtype=torch.float16,
            local_files_only=True,
        )

        embedder_path = os.getenv("BGE_MODEL_PATH", "BAAI/bge-m3").strip()
        embedder = BGEM3FlagModel(embedder_path, use_fp16=True)
        supabase = create_client(supabase_url, service_role_key)
        return cls(
            torch=torch,
            embedder=embedder,
            tokenizer=tokenizer,
            language_model=language_model,
            supabase=supabase,
        )

    def reply(self, payload: ChatRequest) -> ChatResponse:
        venue_id = database_venue_id(payload.context.venue.id)
        language = payload.message_language or payload.context.visitor.language

        with self.generation_lock:
            embedding = self.embedder.encode(
                [payload.message],
                batch_size=1,
                max_length=512,
            )["dense_vecs"][0]
            retrieval = self.supabase.rpc(
                "match_venu_documents",
                {
                    "query_embedding": format_embedding(embedding),
                    "filter_venue_id": venue_id,
                    "match_count": 5,
                },
            ).execute()
            retrieved_documents = retrieval.data or []

            volunteer_profile = payload.context.volunteer.model_dump()
            visitor_request = {
                "visitor_name": payload.context.visitor.name,
                "categories": payload.context.assistance.categories,
                "note": payload.context.assistance.note,
                "spot_id": payload.context.venue.spot_id,
            }
            system_prompt = create_volunteer_system_prompt(
                volunteer_profile=volunteer_profile,
                visitor_request=visitor_request,
                venue_id=payload.context.venue.id,
                visitor_language=language,
                retrieved_documents=retrieved_documents,
            )
            messages = build_conversation_messages(
                system_prompt,
                [turn.model_dump() for turn in payload.history],
                payload.message,
            )
            model_inputs = self.tokenizer.apply_chat_template(
                messages,
                tokenize=True,
                add_generation_prompt=True,
                return_dict=True,
                return_tensors="pt",
            ).to(self.language_model.device)
            with self.torch.inference_mode():
                generated_ids = self.language_model.generate(
                    **model_inputs,
                    max_new_tokens=256,
                    do_sample=True,
                    temperature=0.7,
                    top_p=0.8,
                    use_cache=False,
                    pad_token_id=self.tokenizer.eos_token_id,
                )

        new_tokens = generated_ids[0][model_inputs["input_ids"].shape[-1]:]
        generated_text = self.tokenizer.decode(new_tokens, skip_special_tokens=True)
        return ChatResponse(reply=limit_reply(generated_text), language=language)


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.engine = VolunteerRAG.from_environment()
    yield
    app.state.engine = None


app = FastAPI(title="VenU Volunteer RAG", lifespan=lifespan)


@app.get("/health")
def health(request: Request) -> dict[str, bool]:
    return {"ok": True, "ready": getattr(request.app.state, "engine", None) is not None}


@app.post("/chat", response_model=ChatResponse, dependencies=[Depends(require_api_key)])
def chat(payload: ChatRequest, request: Request) -> ChatResponse:
    engine = getattr(request.app.state, "engine", None)
    if engine is None:
        raise HTTPException(status_code=503, detail="Volunteer RAG is not ready")
    return engine.reply(payload)
