# EduSphere Cloud Engineering Study Guide

## Key Concepts
1. Service Boundaries: Next.js handles UI, Express handles domain state, FastAPI handles grading and analytics.
2. PostgreSQL Concurrency: Always use transactions and FOR UPDATE row locks for attempt limits.
3. Idempotency: Payment webhooks and submissions carry idempotency keys to avoid duplicates.
