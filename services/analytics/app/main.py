"""EduSphere FastAPI service for deterministic grading, CSV imports, and learning analytics."""

from __future__ import annotations

import json
import logging
import os
import time
import uuid
from contextlib import asynccontextmanager
from typing import Any

from fastapi import Depends, FastAPI, Header, HTTPException, Request, Response, status
from fastapi.responses import JSONResponse, PlainTextResponse
from pydantic import BaseModel, Field

from app.analytics_engine import (
    compute_cohort_performance,
    compute_course_completion_summary,
    compute_learner_progress_report,
    evaluate_at_risk_learners,
    generate_synthetic_cohort,
)
from app.csv_importer import parse_question_bank_csv
from app.grading import (
    aggregate_rubric_scores,
    grade_assessment_deterministic,
    prepare_certificate_payload,
    process_assignment_metadata,
)
from app.schemas import (
    AggregateRubricRequest,
    AssignmentMetadataRequest,
    AtRiskRequest,
    CertificatePrepRequest,
    CourseAnalyticsInput,
    GradeAssessmentRequest,
    LearnerRecord,
)

logger = logging.getLogger("edusphere.analytics")
logging.basicConfig(level=logging.INFO, format="%(message)s")

METRICS = {
    "requests_total": 0,
    "errors_total": 0,
    "assessments_graded_total": 0,
    "csv_imports_total": 0,
    "at_risk_evaluations_total": 0,
}


class CsvImportRequest(BaseModel):
    csv_text: str = Field(..., min_length=1)


class CohortAnalyticsRequest(BaseModel):
    records: list[LearnerRecord] = Field(default_factory=list)


def verify_internal_token(x_internal_token: str | None = Header(default=None)) -> None:
    expected = os.getenv("ANALYTICS_INTERNAL_TOKEN")
    if expected and expected != "CHANGE_ME_INTERNAL_SERVICE_TOKEN" and x_internal_token != expected:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid internal service token")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    logger.info(json.dumps({"event": "analytics_service_started", "port": os.getenv("ANALYTICS_PORT", "8000")}))
    yield
    logger.info(json.dumps({"event": "analytics_service_shutdown"}))


app = FastAPI(
    title="EduSphere Grading & Learning Analytics API",
    version="1.0.0",
    description="Python FastAPI service for deterministic MCQ/rubric grading, CSV validation, and cohort analytics.",
    lifespan=lifespan,
)


@app.middleware("http")
async def request_context_middleware(request: Request, call_next):
    request_id = request.headers.get("X-Request-Id") or str(uuid.uuid4())
    started = time.perf_counter()
    METRICS["requests_total"] += 1
    try:
        response: Response = await call_next(request)
    except Exception:  # noqa: BLE001
        METRICS["errors_total"] += 1
        logger.error(json.dumps({"event": "unhandled_error", "request_id": request_id, "path": request.url.path}))
        return JSONResponse(
            status_code=500,
            content={"error": {"code": "INTERNAL_ERROR", "message": "Analytics service error", "request_id": request_id}},
            headers={"X-Request-Id": request_id},
        )
    elapsed_ms = round((time.perf_counter() - started) * 1000.0, 2)
    response.headers["X-Request-Id"] = request_id
    logger.info(
        json.dumps(
            {
                "event": "http_request",
                "request_id": request_id,
                "method": request.method,
                "path": request.url.path,
                "status_code": response.status_code,
                "duration_ms": elapsed_ms,
            }
        )
    )
    return response


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "edusphere-analytics"}


@app.get("/ready")
def ready() -> dict[str, str]:
    return {"status": "ready", "service": "edusphere-analytics"}


@app.get("/metrics", response_class=PlainTextResponse)
def metrics() -> str:
    lines = [
        f"edusphere_analytics_requests_total {METRICS['requests_total']}",
        f"edusphere_analytics_errors_total {METRICS['errors_total']}",
        f"edusphere_analytics_assessments_graded_total {METRICS['assessments_graded_total']}",
        f"edusphere_analytics_csv_imports_total {METRICS['csv_imports_total']}",
        f"edusphere_analytics_at_risk_evaluations_total {METRICS['at_risk_evaluations_total']}",
    ]
    return "\n".join(lines) + "\n"


@app.post("/grading/assessments", dependencies=[Depends(verify_internal_token)])
def grade_assessment(payload: GradeAssessmentRequest) -> dict[str, Any]:
    try:
        result = grade_assessment_deterministic(payload)
        METRICS["assessments_graded_total"] += 1
        return {"data": result.model_dump()}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/grading/rubrics/aggregate", dependencies=[Depends(verify_internal_token)])
def aggregate_rubric(payload: AggregateRubricRequest) -> dict[str, Any]:
    try:
        result = aggregate_rubric_scores(payload)
        return {"data": result.model_dump()}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/content/csv/import-questions", dependencies=[Depends(verify_internal_token)])
def import_questions_csv(payload: CsvImportRequest) -> dict[str, Any]:
    try:
        result = parse_question_bank_csv(payload.csv_text)
        METRICS["csv_imports_total"] += 1
        return {"data": result}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/content/assignments/metadata", dependencies=[Depends(verify_internal_token)])
def extract_assignment_metadata(payload: AssignmentMetadataRequest) -> dict[str, Any]:
    result = process_assignment_metadata(payload)
    return {"data": result.model_dump()}


@app.post("/certificates/prepare", dependencies=[Depends(verify_internal_token)])
def prepare_certificate(payload: CertificatePrepRequest) -> dict[str, Any]:
    result = prepare_certificate_payload(payload)
    return {"data": result.model_dump()}


@app.post("/analytics/courses/completion")
def course_completion(payload: CourseAnalyticsInput) -> dict[str, Any]:
    return {"data": compute_course_completion_summary(payload)}


@app.post("/analytics/learners/progress")
def learner_progress(payload: LearnerRecord) -> dict[str, Any]:
    return {"data": compute_learner_progress_report(payload)}


@app.post("/analytics/cohorts/performance")
def cohort_performance(payload: CohortAnalyticsRequest) -> dict[str, Any]:
    records = payload.records if payload.records else generate_synthetic_cohort(size=30, seed=42)
    return {"data": compute_cohort_performance(records)}


@app.post("/analytics/cohorts/at-risk")
def at_risk_learners(payload: AtRiskRequest) -> dict[str, Any]:
    METRICS["at_risk_evaluations_total"] += 1
    return {"data": evaluate_at_risk_learners(payload)}


@app.get("/analytics/synthetic-cohort")
def synthetic_cohort(size: int = 30, seed: int = 42) -> dict[str, Any]:
    if size < 1 or size > 500:
        raise HTTPException(status_code=400, detail="size must be between 1 and 500")
    records = generate_synthetic_cohort(size=size, seed=seed)
    return {
        "data": {
            "records": [r.model_dump() for r in records],
            "cohort_summary": compute_cohort_performance(records),
            "at_risk": evaluate_at_risk_learners(AtRiskRequest(records=records)),
        }
    }
