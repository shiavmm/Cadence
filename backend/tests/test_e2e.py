import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

# Use an isolated test SQLite database
TEST_DB = Path(__file__).resolve().parent / "test_cadence.db"
if TEST_DB.exists():
    TEST_DB.unlink()

os.environ["DATABASE_URL"] = f"sqlite:///{TEST_DB.as_posix()}"

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from fastapi.testclient import TestClient  # noqa: E402
from app.database import engine  # noqa: E402
from app.main import app  # noqa: E402


def run_all_tests():
    with TestClient(app) as client:
        # 1. Health check
        r = client.get("/api/health")
        assert r.status_code == 200 and r.json()["status"] == "ok", r.text

        # 2. Register a fresh user and confirm empty workspace (no dummy entries)
        r_reg = client.post(
            "/api/auth/register",
            json={
                "name": "Jordan Lee",
                "email": "jordan@cadence.app",
                "password": "securepassword1",
            },
        )
        assert r_reg.status_code == 201, r_reg.text
        token = r_reg.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

        # Verify login works with newly registered credentials
        r_login = client.post(
            "/api/auth/login",
            json={"email": "jordan@cadence.app", "password": "securepassword1"},
        )
        assert r_login.status_code == 200, r_login.text

        # 3. Verify fresh user starts with zero dummy tasks
        r = client.get("/api/tasks", headers=headers)
        assert r.status_code == 200, r.text
        tasks = r.json()
        assert len(tasks) == 0, f"Expected clean workspace, got {len(tasks)} tasks"

        # 4. Create -> Update -> Delete task + priority recalculation
        tomorrow = (datetime.now(timezone.utc) + timedelta(hours=14)).isoformat()
        r = client.post(
            "/api/tasks",
            headers=headers,
            json={
                "title": "Prepare systems design slides",
                "description": "Include architecture diagram",
                "due_at": tomorrow,
                "importance": 5,
                "estimated_minutes": 180,
                "category": "Academics",
                "tags": ["slides", "demo"],
                "status": "Pending",
                "dependency_ids": [],
            },
        )
        assert r.status_code == 201, r.text
        created = r.json()
        assert created["priority_level"] in ("Critical", "High")
        task_id = created["id"]

        # Update status to Completed -> priority reason updates
        r = client.patch(
            f"/api/tasks/{task_id}",
            headers=headers,
            json={"status": "Completed"},
        )
        assert r.status_code == 200 and r.json()["status"] == "Completed"

        # Create an active overdue task so schedule & reminders have active items
        yesterday = (datetime.now(timezone.utc) - timedelta(hours=4)).isoformat()
        r_active = client.post(
            "/api/tasks",
            headers=headers,
            json={
                "title": "Finish API integration tests",
                "description": "Verify all endpoints",
                "due_at": yesterday,
                "importance": 4,
                "estimated_minutes": 120,
                "category": "Engineering",
                "tags": ["tests"],
                "status": "Pending",
                "dependency_ids": [],
            },
        )
        assert r_active.status_code == 201, r_active.text
        assert r_active.json()["priority_level"] == "Critical"

        # 5. Daily Schedule generation & overlap validation
        today = datetime.now().astimezone().strftime("%Y-%m-%d")
        r = client.post(
            "/api/schedule/generate",
            headers=headers,
            json={
                "schedule_date": today,
                "include_breaks": True,
                "reschedule_unfinished": True,
            },
        )
        assert r.status_code == 200, r.text
        blocks = r.json()["blocks"]
        assert len(blocks) >= 2
        # Verify non-overlapping sorted blocks
        for i in range(1, len(blocks)):
            assert blocks[i]["start_time"] >= blocks[i - 1]["end_time"], (
                f"Overlap detected: {blocks[i - 1]} vs {blocks[i]}"
            )

        # Manual block creation & overlap guard
        r_custom = client.post(
            "/api/schedule/blocks",
            headers=headers,
            json={
                "schedule_date": today,
                "title": "Evening Review",
                "block_type": "custom",
                "start_time": "20:00",
                "end_time": "20:30",
                "is_locked": True,
                "notes": "Daily wrap-up",
            },
        )
        assert r_custom.status_code == 201, r_custom.text

        r_overlap = client.post(
            "/api/schedule/blocks",
            headers=headers,
            json={
                "schedule_date": today,
                "title": "Conflicting Call",
                "block_type": "custom",
                "start_time": "20:15",
                "end_time": "20:45",
                "is_locked": True,
                "notes": "",
            },
        )
        assert r_overlap.status_code == 400

        # 6. Reminders synced with overdue/deadlines/schedule changes
        r = client.get(f"/api/reminders?local_date={today}", headers=headers)
        assert r.status_code == 200
        reminders = r.json()
        assert len(reminders) > 0
        r_read = client.post(f"/api/reminders/{reminders[0]['id']}/read", headers=headers)
        assert r_read.status_code == 200 and r_read.json()["is_read"] is True

        # 7. AI Assistant grounded interactions
        prompts = [
            "Add a task to complete my Python assignment by Friday",
            "What should I focus on today?",
            "Which tasks are most urgent?",
            "I have two free hours. What can I complete?",
            "Reschedule my unfinished tasks",
        ]
        for p in prompts:
            rc = client.post(
                "/api/assistant/chat",
                headers=headers,
                json={"message": p, "local_date": today},
            )
            assert rc.status_code == 200, rc.text
            msg = rc.json()["assistant_message"]
            assert msg["content"]
            assert msg["metadata"]["ai_mode"] == "demo"

        # Verify Python assignment was actually persisted in DB
        r_search = client.get("/api/tasks?search=Python", headers=headers)
        assert any("Python" in t["title"] for t in r_search.json())

        # 8. Analytics
        r_ana = client.get("/api/analytics", headers=headers)
        assert r_ana.status_code == 200
        ana = r_ana.json()
        assert ana["summary"]["completed_count"] >= 1
        assert len(ana["weekly_trend"]) == 7
        assert len(ana["category_breakdown"]) >= 1

        # 9. Settings update & validation
        r_set = client.patch(
            "/api/settings",
            headers=headers,
            json={"work_start_time": "08:30", "work_end_time": "17:30", "break_minutes": 10},
        )
        assert r_set.status_code == 200 and r_set.json()["work_start_time"] == "08:30"

        # Cleanup temporary created task
        r_del = client.delete(f"/api/tasks/{task_id}", headers=headers)
        assert r_del.status_code == 204

        # 10. Invalid login check
        r_bad = client.post(
            "/api/auth/login",
            json={"email": "jordan@cadence.app", "password": "wrongpassword"},
        )
        assert r_bad.status_code == 401

    engine.dispose()
    if TEST_DB.exists():
        TEST_DB.unlink()
    print("ALL E2E TESTS PASSED")


if __name__ == "__main__":
    run_all_tests()
