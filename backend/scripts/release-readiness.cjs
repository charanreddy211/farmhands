const apiBase = (process.env.FARMHANDS_API_URL || 'http://127.0.0.1:3000/api').replace(/\/$/, '');

async function read(path) {
  const response = await fetch(`${apiBase}${path}`);
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`${path} returned HTTP ${response.status}: ${JSON.stringify(body)}`);
  return body;
}

async function main() {
  const live = await read('/health/live');
  if (live.status !== 'ok') throw new Error('Liveness status is not ok.');

  const ready = await read('/health/ready');
  if (ready.status !== 'ok' || ready.database !== 'ok') throw new Error('Readiness did not confirm the database.');
  if (!ready.asyncJobs || !ready.metrics) throw new Error('Readiness did not expose async-job and metrics summaries.');
  if (typeof ready.asyncJobs.total !== 'number' || ready.asyncJobs.total < 2) {
    throw new Error('Readiness did not report the durable maintenance and notification jobs.');
  }

  const metrics = await read('/health/metrics');
  if (metrics.status !== 'ok' || typeof metrics.metrics?.requestCount !== 'number') {
    throw new Error('Metrics endpoint did not return request counters.');
  }
  console.log('Release readiness passed: live, database, durable jobs, and metrics are healthy.');
}

main().catch((error) => {
  console.error(`Release readiness failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
