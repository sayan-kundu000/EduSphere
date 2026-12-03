export const metricsState = {
  httpRequestsTotal: 0,
  httpErrorsTotal: 0,
  authLoginsTotal: 0,
  enrollmentsCreatedTotal: 0,
  attemptsStartedTotal: 0,
  attemptsSubmittedTotal: 0,
  certificatesIssuedTotal: 0,
  jobsEnqueuedTotal: 0,
  jobsFailedTotal: 0,
};

export function renderPrometheusMetrics(): string {
  return [
    `# HELP edusphere_http_requests_total Total HTTP requests handled`,
    `# TYPE edusphere_http_requests_total counter`,
    `edusphere_http_requests_total ${metricsState.httpRequestsTotal}`,
    `# HELP edusphere_http_errors_total Total 5xx HTTP responses`,
    `# TYPE edusphere_http_errors_total counter`,
    `edusphere_http_errors_total ${metricsState.httpErrorsTotal}`,
    `edusphere_auth_logins_total ${metricsState.authLoginsTotal}`,
    `edusphere_enrollments_created_total ${metricsState.enrollmentsCreatedTotal}`,
    `edusphere_attempts_started_total ${metricsState.attemptsStartedTotal}`,
    `edusphere_attempts_submitted_total ${metricsState.attemptsSubmittedTotal}`,
    `edusphere_certificates_issued_total ${metricsState.certificatesIssuedTotal}`,
    `edusphere_jobs_enqueued_total ${metricsState.jobsEnqueuedTotal}`,
    `edusphere_jobs_failed_total ${metricsState.jobsFailedTotal}`,
    '',
  ].join('\n');
}
