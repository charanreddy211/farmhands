// Read-only aggregate diagnostics. Never prints credentials, names or coordinates.
require('dotenv').config();
const { Client } = require('pg');
const local = process.env.USE_LOCAL_SERVICES === undefined
  ? process.env.NODE_ENV !== 'production'
  : process.env.USE_LOCAL_SERVICES === 'true';
const client = new Client({
  ...(local ? {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USERNAME || 'farmhands',
    password: process.env.DB_PASSWORD || 'farmhands',
    database: process.env.DB_DATABASE || 'farmhands',
  } : { connectionString: process.env.DATABASE_URL }),
  connectionTimeoutMillis: 5000,
  statement_timeout: 5000,
});
(async () => {
  try {
    await client.connect();
    const { rows } = await client.query(`
      SELECT
        count(*) FILTER (WHERE 'labour' = ANY(roles))::int AS labour_profiles,
        count(*) FILTER (WHERE 'labour' = ANY(roles) AND "tractorServiceMode" IS NULL)::int AS farm_labour_profiles,
        count(*) FILTER (WHERE 'labour' = ANY(roles) AND "tractorServiceMode" IS NULL
          AND "labourLatitude" IS NOT NULL AND "labourLongitude" IS NOT NULL)::int AS located_labour,
        count(*) FILTER (WHERE 'labour' = ANY(roles) AND "tractorServiceMode" IS NULL
          AND ("labourLatitude" IS NULL OR "labourLongitude" IS NULL)
          AND "homeLatitude" IS NOT NULL AND "homeLongitude" IS NOT NULL)::int AS home_only_location,
        count(*) FILTER (WHERE 'labour' = ANY(roles) AND "tractorServiceMode" IS NULL
          AND cardinality("labourAvailableDates") > 0)::int AS with_availability_dates,
        count(*) FILTER (WHERE 'labour' = ANY(roles) AND "tractorServiceMode" IS NULL
          AND "labourLatitude" IS NOT NULL AND "labourLongitude" IS NOT NULL
          AND (timezone('Asia/Kolkata', now())::date + 1) = ANY("labourAvailableDates"))::int AS located_free_tomorrow,
        count(*) FILTER (WHERE 'labour' = ANY(roles) AND "tractorServiceMode" IS NULL
          AND cardinality("labourAvailableDates") = 0)::int AS no_dates_selected,
        count(*) FILTER (WHERE 'labour' = ANY(roles) AND "tractorServiceMode" IS NULL
          AND lower(trim("labourArea")) = lower(trim("homeAddress"))
          AND "homeLatitude" IS NOT NULL AND "homeLongitude" IS NOT NULL
          AND ("labourLatitude" IS NULL OR "labourLongitude" IS NULL))::int AS matching_home_location
      FROM users
    `);
    console.log(JSON.stringify({ databaseMode: local ? 'local' : 'configured remote', ...rows[0] }, null, 2));
  } catch (error) {
    console.error('Read-only diagnostic could not connect or query:', error.code || error.name);
    process.exitCode = 1;
  } finally {
    await client.end().catch(() => {});
  }
})();
