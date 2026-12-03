// Edit/remove: admin client delete and main-admin edit of another admin
const request = require('supertest');
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const { MongoMemoryServer } = require('mongodb-memory-server');

jest.mock('../../src/util/emailer', () => ({
  sendInquiryNotification: jest.fn().mockResolvedValue(),
  sendConfirmation: jest.fn().mockResolvedValue(),
  sendReply: jest.fn().mockResolvedValue(),
  sendReplyEmail: jest.fn().mockResolvedValue(),
  sendClientWelcome: jest.fn().mockResolvedValue(),
}));

process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-session-secret';

const app = require('../../src/app');
const Admin = require('../../src/models/Admin');
const Client = require('../../src/models/Client');
const Remittance = require('../../src/models/Remittance');

let mongo;
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
});
afterAll(async () => {
  await mongoose.connection.close();
  if (mongo) await mongo.stop();
});

let agent, mainId, otherId, clientId;
beforeEach(async () => {
  await Promise.all([Admin.deleteMany({}), Client.deleteMany({}), Remittance.deleteMany({})]);
  const main = await Admin.create({ username: 'plmbadmin', isMain: true, password: await bcrypt.hash('Plmb2026.', 10) });
  const other = await Admin.create({ username: 'otheradmin1', name: 'Old Name', email: 'old@firm.com', password: await bcrypt.hash('Other2026.', 10) });
  mainId = String(main._id);
  otherId = String(other._id);
  agent = request.agent(app);
  await agent.post('/api/admin/login').send({ username: 'plmbadmin', password: 'Plmb2026.' });

  const res = await agent.post('/api/admin/clients').send({
    email: 'client@biz.com', firstName: 'Ana', lastName: 'Reyes',
    phoneNumber: '09171234567', address: '1 Rizal Ave', city: 'Manila', businessName: 'Biz',
  });
  clientId = res.body.client.id;
});

describe('DELETE /api/admin/clients/:id', () => {
  it('deletes the client and their remittance records', async () => {
    await Remittance.create({ client: clientId, taxType: 'VAT', amount: 100 });
    const res = await agent.delete(`/api/admin/clients/${clientId}`);
    expect(res.status).toBe(200);
    expect(await Client.findById(clientId)).toBeNull();
    expect(await Remittance.countDocuments({ client: clientId })).toBe(0);
  });

  it('returns 404 for an unknown client', async () => {
    const res = await agent.delete(`/api/admin/clients/${new mongoose.Types.ObjectId()}`);
    expect(res.status).toBe(404);
  });

  it('returns 400 for a malformed id', async () => {
    const res = await agent.delete('/api/admin/clients/not-an-id');
    expect(res.status).toBe(400);
  });

  it('requires an admin session', async () => {
    const res = await request(app).delete(`/api/admin/clients/${clientId}`);
    expect(res.status).toBe(401);
    expect(await Client.findById(clientId)).not.toBeNull();
  });
});

describe('PUT /api/admin/users/:id', () => {
  it('lets the main admin change another admin\'s username, name, and email', async () => {
    const res = await agent.put(`/api/admin/users/${otherId}`).send({
      username: 'NewAdmin123', name: '  New Name ', email: 'NEW@firm.com',
    });
    expect(res.status).toBe(200);
    expect(res.body.admin).toMatchObject({ username: 'newadmin123', name: 'New Name', email: 'new@firm.com' });
    const saved = await Admin.findById(otherId);
    expect(saved.username).toBe('newadmin123');
  });

  it('rejects a username that another admin already has', async () => {
    const res = await agent.put(`/api/admin/users/${otherId}`).send({ username: 'plmbadmin' });
    expect(res.status).toBe(409);
  });

  it('keeps the admin\'s own current username and email as valid', async () => {
    const res = await agent.put(`/api/admin/users/${otherId}`).send({
      username: 'otheradmin1', email: 'old@firm.com',
    });
    expect(res.status).toBe(200);
  });

  it('applies the same username length rules as the self-edit', async () => {
    const res = await agent.put(`/api/admin/users/${otherId}`).send({ username: 'short' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/at least 8/);
  });

  it('rejects an invalid email', async () => {
    const res = await agent.put(`/api/admin/users/${otherId}`).send({ username: 'otheradmin1', email: 'nope' });
    expect(res.status).toBe(400);
  });

  it('returns 404 for an unknown admin', async () => {
    const res = await agent.put(`/api/admin/users/${new mongoose.Types.ObjectId()}`).send({ username: 'ghostadmin' });
    expect(res.status).toBe(404);
  });

  it('lets a main admin edit another main admin', async () => {
    await Admin.findByIdAndUpdate(otherId, { isMain: true });
    const res = await agent.put(`/api/admin/users/${otherId}`).send({ username: 'otheradmin2' });
    expect(res.status).toBe(200);
  });

  it('refuses a non-main admin', async () => {
    await Admin.findByIdAndUpdate(mainId, { isMain: false });
    const res = await agent.put(`/api/admin/users/${otherId}`).send({ username: 'otheradmin2' });
    expect(res.status).toBe(403);
  });
});
