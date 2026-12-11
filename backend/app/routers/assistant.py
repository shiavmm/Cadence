import json
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.config import settings
from app.database import get_db
from app.models import ChatMessage, User
from app.schemas import ChatMessageOut, ChatRequest
from app.services.ai_service import handle_assistant_message


router = APIRouter(prefix="/api/assistant", tags=["assistant"])


def _serialize(msg: ChatMessage) -> ChatMessageOut:
    try:
        meta = json.loads(msg.metadata_json or "{}")
    except Exception:
        meta = {}
    return ChatMessageOut(
        id=msg.id,
        role=msg.role,  # type: ignore[arg-type]
        content=msg.content,
        metadata=meta,
        created_at=msg.created_at,
    )


@router.get("/status")
def assistant_status(current_user: User = Depends(get_current_user)):
    return {
        "ai_mode": "demo" if settings.ai_provider == "demo" else "live",
        "ai_provider": (
            "demo-rule-engine"
            if settings.ai_provider == "demo"
            else f"{settings.ai_provider}:{settings.openai_model if settings.ai_provider == 'openai' else settings.gemini_model}"
        ),
    }


@router.get("/messages", response_model=list[ChatMessageOut])
def get_history(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    msgs = (
        db.query(ChatMessage)
        .filter(ChatMessage.user_id == current_user.id)
        .order_by(ChatMessage.created_at.asc())
        .limit(80)
        .all()
    )
    return [_serialize(m) for m in msgs]


@router.post("/chat")
async def chat(
    payload: ChatRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    user_msg = ChatMessage(
        user_id=current_user.id,
        role="user",
        content=payload.message.strip(),
        metadata_json="{}",
    )
    db.add(user_msg)
    db.commit()
    db.refresh(user_msg)

    reply_text, metadata = await handle_assistant_message(
        db=db,
        user_id=current_user.id,
        user_message=payload.message,
        local_date=payload.local_date,
    )
    assistant_msg = ChatMessage(
        user_id=current_user.id,
        role="assistant",
        content=reply_text,
        metadata_json=json.dumps(metadata),
    )
    db.add(assistant_msg)
    db.commit()
    db.refresh(assistant_msg)

    return {
        "user_message": _serialize(user_msg),
        "assistant_message": _serialize(assistant_msg),
    }


@router.delete("/messages")
def clear_history(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    db.query(ChatMessage).filter(ChatMessage.user_id == current_user.id).delete()
    db.commit()
    return {"ok": True}
