// Seed only a disposable local database for manual browser verification.
const { randomUUID } = require('node:crypto');
const base = 'http://127.0.0.1:3105/api';
if (process.env.SPRAY_TEST_ALLOW_WRITES !== '1') throw new Error('Disposable local test database required.');

async function request(path, method, body, token) {
  const response = await fetch(base + path, { method, headers: {
    'Content-Type': 'application/json', 'Idempotency-Key': randomUUID(),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  }, body: JSON.stringify(body) });
  const data = await response.json();
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${JSON.stringify(data)}`);
  return data;
}

async function main() {
  for (const [phone, role, name] of [
    ['9000001043', 'farmer', 'Test Farmer'], ['9000001044', 'sprayer', 'Test Operator'],
  ]) {
    const session = await request('/auth/verify-otp', 'POST', { phone, otp: '123456' });
    await request(`/users/${session.user.id}`, 'PATCH', {
      firstName: name, roles: [role], onboardingComplete: true, homeAddress: 'Akloor, Telangana, India',
      homeLatitude: 18.7, homeLongitude: 78.4,
    }, session.token);
    if (role === 'sprayer') await request('/spray/operator-profile', 'PUT', {
      area: 'Akloor', serviceRadiusKm: 20, ratePerAcre: 500, equipment: 'Drone', available: true,
    }, session.token);
    console.log(`Prepared ${role} test account ${phone}`);
  }
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });
