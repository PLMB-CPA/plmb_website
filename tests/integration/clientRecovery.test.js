const request = require('supertest');
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const { MongoMemoryServer } = require('mongodb-memory-server');

jest.mock('../../src/util/emailer', () => ({
  sendClientRecoveryEmail: jest.fn().mockResolvedValue(),
}));

process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-session-secret';

const app = require('../../src/app');
const Client = require('../../src/models/Client');
const { sendClientRecoveryEmail } = require('../../src/util/emailer');

const CLIENT = {
  email: 'client@example.com',
  firstName: 'Demo',
  lastName: 'Client',
  phoneNumber: '0000000000',
  address: 'Test Address',
  city: 'Manila',
  businessName: 'Test Business',
};
const CURRENT_PASSWORD = 'ClientCurrent2026!';
const NEW_PASSWORD = 'ClientUpdated2026!';

let mongo;

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
});

afterAll(async () => {
  await mongoose.connection.close();
  if (mongo) await mongo.stop();
});

beforeEach(async () => {
  await Client.deleteMany({});
  await Client.create({ ...CLIENT, password: await bcrypt.hash(CURRENT_PASSWORD, 10) });
  jest.clearAllMocks();
  process.env.PUBLIC_BASE_URL = 'https://portal.example.com';
  process.env.NODE_ENV = 'test';
});

afterEach(() => {
  delete process.env.PUBLIC_BASE_URL;
  process.env.NODE_ENV = 'test';
});

test('sends a generic recovery response and emails a token only for a registered client', async () => {
  const res = await request(app)
    .post('/api/client/recovery/request')
    .send({ email: ` ${CLIENT.email.toUpperCase()} ` });

  expect(res.status).toBe(200);
  expect(res.body.message).toMatch(/if a client account is registered/i);
  expect(sendClientRecoveryEmail).toHaveBeenCalledTimes(1);
  expect(sendClientRecoveryEmail.mock.calls[0][0]).toBe(CLIENT.email);

  const resetUrl = new URL(sendClientRecoveryEmail.mock.calls[0][1]);
  expect(resetUrl.origin).toBe('https://portal.example.com');
  expect(resetUrl.pathname).toBe('/client/reset-password');
  const token = resetUrl.searchParams.get('token');
  expect(token).toMatch(/^[a-f0-9]{64}$/);

  const client = await Client.findOne({ email: CLIENT.email })
    .select('+resetTokenHash +resetTokenExpiresAt');
  expect(client.resetTokenHash).toBe(crypto.createHash('sha256').update(token).digest('hex'));

  const unknown = await request(app)
    .post('/api/client/recovery/request')
    .send({ email: 'unknown@example.com' });
  expect(unknown.body).toEqual(res.body);
  expect(sendClientRecoveryEmail).toHaveBeenCalledTimes(1);
});

test('resets the password once and removes the recovery token', async () => {
  await request(app).post('/api/client/recovery/request').send({ email: CLIENT.email });
  const token = new URL(sendClientRecoveryEmail.mock.calls[0][1]).searchParams.get('token');

  const reset = await request(app)
    .post('/api/client/recovery/reset')
    .send({ token, newPassword: NEW_PASSWORD });
  expect(reset.status).toBe(200);

  const client = await Client.findOne({ email: CLIENT.email })
    .select('+resetTokenHash +resetTokenExpiresAt');
  expect(await bcrypt.compare(NEW_PASSWORD, client.password)).toBe(true);
  expect(client.mustChangePassword).toBe(false);
  expect(client.resetTokenHash).toBeNull();
  expect(client.resetTokenExpiresAt).toBeNull();

  const replay = await request(app)
    .post('/api/client/recovery/reset')
    .send({ token, newPassword: 'AnotherPassword2026!' });
  expect(replay.status).toBe(400);
  expect(replay.body.code).toBe('INVALID_RECOVERY_TOKEN');
});
