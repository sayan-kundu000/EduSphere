"""Automated pytest & HTTPX test suite for EduSphere grading, CSV utilities, and FastAPI analytics."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient

from app.benchmark import run_benchmark
from app.main import app

client = TestClient(app)


def test_health_ready_metrics():
    h = client.get("/health")
    assert h.status_code == 200
    assert h.json()["status"] == "ok"
    assert "X-Request-Id" in h.headers

    r = client.get("/ready")
    assert r.status_code == 200
    assert r.json()["status"] == "ready"

    m = client.get("/metrics")
    assert m.status_code == 200
    assert "edusphere_analytics_requests_total" in m.text


def test_deterministic_mcq_and_partial_credit():
    payload = {
        "assessment_id": "a1",
        "attempt_id": "att1",
        "passing_score_percent": 70,
        "questions": [
            {
                "id": "q1",
                "prompt": "Capital of France?",
                "question_type": "single_choice",
                "options": ["Paris", "Berlin", "Rome"],
                "correct_answers": ["Paris"],
                "points": 10,
                "partial_credit": False,
            },
            {
                "id": "q2",
                "prompt": "Pick two primes",
                "question_type": "multi_choice",
                "options": ["2", "3", "4", "9"],
                "correct_answers": ["2", "3"],
                "points": 20,
                "partial_credit": True,
            },
        ],
        "submitted_answers": {
            "q1": ["Paris"],
            "q2": ["2"],
        },
    }
    res = client.post("/grading/assessments", json=payload)
    assert res.status_code == 200
    data = res.json()["data"]
    assert data["score_points"] == 20  # 10 + 10 partial credit
    assert data["max_points"] == 30
    assert data["score_percent"] == 67
    assert data["passed"] is False
    assert data["grading_state"] == "auto_graded"


def test_short_answer_triggers_pending_review():
    payload = {
        "assessment_id": "a2",
        "attempt_id": "att2",
        "passing_score_percent": 70,
        "questions": [
            {
                "id": "q1",
                "prompt": "Explain RBAC",
                "question_type": "short_answer",
                "points": 20,
            }
        ],
        "submitted_answers": {"q1": "Role based access control."},
    }
    res = client.post("/grading/assessments", json=payload)
    assert res.status_code == 200
    data = res.json()["data"]
    assert data["requires_manual_review"] is True
    assert data["grading_state"] == "pending_review"
    assert data["passed"] is False


def test_rubric_aggregation_valid_and_boundary_error():
    valid = {
        "assignment_id": "asg-1",
        "submission_id": "sub-1",
        "passing_score_percent": 75,
        "criteria": [
            {"criterion_id": "c1", "title": "Architecture", "max_points": 50, "weight": 2.0},
            {"criterion_id": "c2", "title": "Tests", "max_points": 50, "weight": 1.0},
        ],
        "scores": [
            {"criterion_id": "c1", "awarded_points": 45, "comment": "Strong boundaries"},
            {"criterion_id": "c2", "awarded_points": 40, "comment": "Good coverage"},
        ],
    }
    res = client.post("/grading/rubrics/aggregate", json=valid)
    assert res.status_code == 200
    assert res.json()["data"]["weighted_percent"] == 87
    assert res.json()["data"]["passed"] is True

    invalid = dict(valid)
    invalid["scores"] = [
        {"criterion_id": "c1", "awarded_points": 99, "comment": "Too high"},
        {"criterion_id": "c2", "awarded_points": 40, "comment": "Ok"},
    ]
    bad = client.post("/grading/rubrics/aggregate", json=invalid)
    assert bad.status_code == 400


def test_csv_import_handles_valid_and_invalid_rows():
    csv_text = (
        "prompt,question_type,options,correct_answers,points,partial_credit\n"
        "\"What is SQL?\",single_choice,\"Query Language|Style Sheet\",Query Language,10,false\n"
        "\"Broken row\",single_choice,\"OnlyOne\",Missing,notanint,false\n"
    )
    res = client.post("/content/csv/import-questions", json={"csv_text": csv_text})
    assert res.status_code == 200
    data = res.json()["data"]
    assert data["valid_count"] == 1
    assert data["error_count"] == 1
    assert data["errors"][0]["line"] == 3


def test_assignment_metadata_and_certificate_prep():
    now = datetime.now(UTC)
    meta_res = client.post(
        "/content/assignments/metadata",
        json={
            "submission_id": "sub-99",
            "content_text": "PostgreSQL uses ACID transactions and row locks.",
            "submission_url": "https://github.com/sayan-kundu000/EduSphere",
            "attachment_name": "report.pdf",
            "attachment_mime": "application/pdf",
            "attachment_size_bytes": 1024,
            "submitted_at": now.isoformat(),
            "due_at": (now - timedelta(hours=2)).isoformat(),
        },
    )
    assert meta_res.status_code == 200
    meta = meta_res.json()["data"]
    assert meta["word_count"] == 7
    assert meta["is_late"] is True
    assert meta["has_safe_attachment"] is True

    ineligible = client.post(
        "/certificates/prepare",
        json={
            "user_id": "u1",
            "learner_name": "Alex Learner",
            "course_id": "c1",
            "course_title": "Cloud 101",
            "completion_percent": 90,
            "assessment_score_percent": 85,
            "assignment_score_percent": 85,
            "passing_threshold": 70,
            "signing_secret": "super_secret_signing_key",
        },
    )
    assert ineligible.status_code == 200
    assert ineligible.json()["data"]["eligible"] is False

    eligible = client.post(
        "/certificates/prepare",
        json={
            "user_id": "u1",
            "learner_name": "Alex Learner",
            "course_id": "c1",
            "course_title": "Cloud 101",
            "completion_percent": 100,
            "assessment_score_percent": 88,
            "assignment_score_percent": 92,
            "passing_threshold": 70,
            "signing_secret": "super_secret_signing_key",
        },
    )
    assert eligible.status_code == 200
    cert = eligible.json()["data"]
    assert cert["eligible"] is True
    assert cert["verification_code"].startswith("EDU-")


def test_analytics_and_internal_auth_guard(monkeypatch):
    syn = client.get("/analytics/synthetic-cohort?size=25&seed=7")
    assert syn.status_code == 200
    payload = syn.json()["data"]
    assert len(payload["records"]) == 25
    assert payload["cohort_summary"]["total_enrollments"] == 25

    monkeypatch.setenv("ANALYTICS_INTERNAL_TOKEN", "strict-token")
    unauth = client.post("/content/csv/import-questions", json={"csv_text": "a,b"})
    assert unauth.status_code == 401
    monkeypatch.delenv("ANALYTICS_INTERNAL_TOKEN", raising=False)


def test_benchmark_passes():
    stats = run_benchmark()
    assert stats["graded_attempts"] == 500
    assert stats["cohort_size"] == 500
