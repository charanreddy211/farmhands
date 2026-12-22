const { Client } = require('pg');

const analyze = process.env.FARMHANDS_EXPLAIN_ANALYZE === 'true';
const explainOptions = analyze ? 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)' : 'EXPLAIN (FORMAT JSON)';

const queries = [
  {
    name: 'labour discovery candidates',
    text: `${explainOptions}
      SELECT "id"
      FROM "users"
      WHERE $1 = ANY("roles")
        AND "labourAvailable" = true
        AND "labourLatitude" IS NOT NULL
        AND "labourLongitude" IS NOT NULL
      ORDER BY "firstName", "lastName"
      LIMIT 5001`,
    values: ['labour'],
  },
  {
    name: 'live tractor discovery candidates',
    text: `${explainOptions}
      SELECT "id"
      FROM "users"
      WHERE $1 = ANY("roles")
        AND "tractorServiceMode" IS NOT NULL
        AND "tractorOnline" = true
        AND "tractorInRepair" = false
        AND "tractorLocationUpdatedAt" >= now() - interval '15 minutes'
        AND "tractorCurrentLatitude" IS NOT NULL
        AND "tractorCurrentLongitude" IS NOT NULL
      ORDER BY "firstName", "lastName"
      LIMIT 5001`,
    values: ['labour'],
  },
  {
    name: 'confirmed booking lookup',
    text: `${explainOptions}
      SELECT "requestId", "workerId"
      FROM "bookings"
      WHERE "status" = 'confirmed'
        AND "workerId" = $1
      LIMIT 100`,
    values: ['00000000-0000-0000-0000-000000000000'],
  },
];

async function main() {
  const client = new Client({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USERNAME || 'farmhands',
    password: process.env.DB_PASSWORD || 'farmhands',
    database: process.env.DB_DATABASE || 'farmhands',
  });
  await client.connect();
  try {
    for (const query of queries) {
      const result = await client.query(query.text, query.values);
      const plan = result.rows[0]?.['QUERY PLAN']?.[0]?.Plan;
      console.log(JSON.stringify({
        query: query.name,
        analyze,
        node: plan?.['Node Type'] ?? 'unknown',
        relation: plan?.['Relation Name'] ?? null,
        index: plan?.['Index Name'] ?? null,
        planningTimeMs: result.rows[0]?.['QUERY PLAN']?.[0]?.['Planning Time'] ?? null,
        executionTimeMs: result.rows[0]?.['QUERY PLAN']?.[0]?.['Execution Time'] ?? null,
      }));
    }
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
