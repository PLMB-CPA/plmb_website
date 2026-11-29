// F06 Admin processing-time analytics 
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
jest.mock('../../src/util/emailValidator', () => ({
  isValidInquiryEmail: jest.fn().mockResolvedValue({ valid: true }),
}));

process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-session-secret';

const app = require('../../src/app');
const Admin = require('../../src/models/Admin');
const Client = require('../../src/models/Client');
const Inquiry = require('../../src/models/Inquiry');
const Remittance = require('../../src/models/Remittance');
const { sendClientWelcome } = require('../../src/util/emailer');

let mongo;
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
});
afterAll(async () => {
  await mongoose.connection.close();
  if (mongo) await mongo.stop();
});

let agent, adminId, clientId, clientEmail;
beforeEach(async () => {
  await Promise.all([Admin.deleteMany({}), Client.deleteMany({}), Inquiry.deleteMany({}), Remittance.deleteMany({})]);
  const admin = await Admin.create({ username: 'plmbadmin', password: await bcrypt.hash('Plmb2026.', 10) });
  adminId = String(admin._id);
  agent = request.agent(app);
  await agent.post('/api/admin/login').send({ username: 'plmbadmin', password: 'Plmb2026.' });
  clientEmail = 'client@biz.com';
  const res = await agent.post('/api/admin/clients').send({
    email: clientEmail, firstName: 'Ana', lastName: 'Reyes',
    phoneNumber: '09171234567', address: '1 Rizal Ave', city: 'Manila', businessName: 'Biz',
  });
  clientId = res.body.client.id;
});

// ---------- helpers ----------
const newInquiry = (o = {}) => Inquiry.create({
  firstName: 'A', lastName: 'B', businessName: 'X', email: 'a@b.com',
  industrySector: 'Retail', category: 'Other', subject: 'S', message: 'M', ...o,
});
const createRemittanceViaApi = async (o = {}) => {
  const res = await agent.post('/api/admin/remittances').send({ client: clientId, taxType: 'VAT', amount: 100, ...o });
  expect(res.status).toBe(201);
  return res.body.remittance._id;
};
const setStatus = (id, status) => agent.put(`/api/admin/remittances/${id}`).send({ status });
const listRemittances = async () => (await agent.get('/api/admin/remittances')).body;

function hasKeyMatching(obj, regex, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 6) return false;
  return Object.keys(obj).some((k) => regex.test(k) || hasKeyMatching(obj[k], regex, depth + 1));
}
const ANALYTICS_BODY_KEYS = ['inquiries', 'remittances', 'totalAdmins', 'byStatus', 'avgResponseMinutes', 'overdue'];

// ================================================================ AC1
describe('F06 AC1 · per-item data available today', () => {
  // SITUATION: a remittance was just created.
  // CHECKS: admin list gives intake time (createdAt) and status
  test('remittance items expose intake time and current status', async () => {
    await createRemittanceViaApi();
    const [item] = await listRemittances();
    expect(Number.isNaN(Date.parse(item.createdAt))).toBe(false);
    expect(item.status).toBe('Pending');
  });

  // SITUATION: status moves Pending -> Processing -> Completed.
  // CHECKS: status is updated correctly each step (the data any timing feature must build on).
  test('remittance status changes are persisted', async () => {
    const id = await createRemittanceViaApi();
    expect((await setStatus(id, 'Processing')).status).toBe(200);
    expect((await listRemittances())[0].status).toBe('Processing');
    expect((await setStatus(id, 'Completed')).status).toBe(200);
    expect((await listRemittances())[0].status).toBe('Completed');
  });

  // SITUATION: answered inquiry with known intake + reply times.
  // CHECKS: list returns intake (date), derived status, total processing time and overdue flag.
  test('inquiry items expose intake time, status and total processing time', async () => {
    await newInquiry({
      isRead: true, isAnswered: true,
      date: new Date('2025-01-06T08:00:00Z'),
      repliedAt: new Date('2025-01-06T10:30:00Z'), // 150 min
    });
    const res = await agent.get('/api/inquiries');
    const [item] = res.body.inquiries;
    expect(item.date).toBeDefined();
    expect(item.status).toBe('answered');
    expect(item.responseTimeMinutes).toBe(150);
    expect(item.isOverdue).toBe(false);
  });

  // SITUATION: unanswered inquiry from 2020.
  // CHECKS: in-progress/overdue states are derived for the admin.
  test('unanswered old inquiries are flagged overdue with no total time yet', async () => {
    await newInquiry({ isRead: true, date: new Date('2020-01-01') });
    const [item] = (await agent.get('/api/inquiries')).body.inquiries;
    expect(item.status).toBe('in_progress');
    expect(item.isOverdue).toBe(true);
    expect(item.responseTimeMinutes).toBeNull();
  });
});

// ================================================================ AC1 · KNOWN GAP
describe('F06 AC1 · KNOWN GAP — total time and time-in-each-stage', () => {

  // SITUATION: completed remittance.
  // EXPECTED BY AC1: a total processing time (intake -> completion).
  // TODAY: only createdAt/updatedAt exist; updatedAt changes on any edit so it is not a completion time.
  test.failing('completed remittance reports a total processing time', async () => {
    const id = await createRemittanceViaApi();
    await setStatus(id, 'Processing');
    await setStatus(id, 'Completed');
    const [item] = await listRemittances();
    expect(hasKeyMatching(item, /completedAt|completionDate|processingTime|totalTime|totalProcessing|turnaround/i)).toBe(true);
  });

  // SITUATION: remittance that went through Processing and Remitted.
  // EXPECTED BY AC1: time spent in each stage (Pending, Processing, Remitted).
  test.failing('remittance reports time spent in each stage', async () => {
    const id = await createRemittanceViaApi();
    await setStatus(id, 'Processing');
    await setStatus(id, 'Remitted');
    const [item] = await listRemittances();
    expect(hasKeyMatching(item, /stage|history|duration|timeIn/i)).toBe(true);
  });

  // SITUATION: inquiry that was read, then answered.
  // EXPECTED BY AC1: time spent in New vs In Progress.
  test.failing('inquiry reports time spent in each stage', async () => {
    await newInquiry({ isRead: true, isAnswered: true, date: new Date('2025-01-06T08:00:00Z'), repliedAt: new Date('2025-01-06T10:00:00Z') });
    const [item] = (await agent.get('/api/inquiries')).body.inquiries;
    expect(hasKeyMatching(item, /stage|history|duration|timeIn|readAt|inProgressAt/i)).toBe(true);
  });

  // SITUATION: dashboard stats.
  // EXPECTED BY AC1 (monitor delays): an average processing time for remittances, like inquiries have.
  test.failing('stats include an average remittance processing time', async () => {
    const id = await createRemittanceViaApi();
    await setStatus(id, 'Completed');
    const res = await agent.get('/api/admin/stats');
    expect(hasKeyMatching(res.body.remittances, /avg|average|processing(Time|Minutes|Duration)/i)).toBe(true);
  });
});

// ================================================================ AC2
describe('F06 AC2 · empty states', () => {
  // SITUATION: nothing exists.
  // CHECKS: endpoints return empty collections with 200 (not 404/500) so the UI can show a no-data message.
  test('list endpoints return empty results, not errors', async () => {
    const rem = await agent.get('/api/admin/remittances');
    expect(rem.status).toBe(200);
    expect(rem.body).toEqual([]);

    const inq = await agent.get('/api/inquiries');
    expect(inq.status).toBe(200);
    expect(inq.body.inquiries).toEqual([]);
  });

  // SITUATION: nothing exists.
  // CHECKS: averages are null (not NaN / 0 / error) when there is nothing to average.
  test('stats have null averages when nothing has been answered', async () => {
    const res = await agent.get('/api/admin/stats');
    expect(res.status).toBe(200);
    expect(res.body.inquiries.avgResponseMinutes).toBeNull();
    expect(JSON.stringify(res.body)).not.toMatch(/NaN|Infinity/);
  });

  // SITUATION: only archived inquiries exist.
  // CHECKS: dashboard treats them as "no data" (all zero).
  test('archived-only data counts as no data in stats', async () => {
    await newInquiry({ isArchived: true });
    const res = await agent.get('/api/admin/stats');
    expect(res.body.inquiries.byStatus).toEqual({ new: 0, in_progress: 0, answered: 0 });
    expect(res.body.pendingInquiries).toBe(0);
  });
});

// ================================================================ AC3
describe('F06 AC3 · analytics are denied to non-admins and disclose nothing', () => {
  const ANALYTICS_ENDPOINTS = [
    '/api/admin/stats',
    '/api/admin/remittances',
    '/api/inquiries',
    '/api/inquiries/stats',
  ];

  beforeEach(async () => {
    await newInquiry({ isAnswered: true, date: new Date('2025-01-01T08:00:00Z'), repliedAt: new Date('2025-01-01T09:00:00Z') });
    await createRemittanceViaApi();
  });

  // SITUATION: no session at all.
  // CHECKS: 401 + generic error, and the body contains none of the analytics fields.
  test.each(ANALYTICS_ENDPOINTS)('guest is denied on GET %s', async (path) => {
    const res = await request(app).get(path);
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'Unauthorized.' });
    ANALYTICS_BODY_KEYS.forEach((k) => expect(hasKeyMatching(res.body, new RegExp(`^${k}$`))).toBe(false));
  });

  // SITUATION: logged in as a CLIENT (authenticated, but not an admin).
  // CHECKS: still denied — "authenticated" is not enough, it must be an admin.
  test.each(ANALYTICS_ENDPOINTS)('a logged-in client is denied on GET %s', async (path) => {
    const welcome = sendClientWelcome.mock.calls.at(-1);
    const tempPassword = welcome[1];
    const clientAgent = request.agent(app);
    const login = await clientAgent.post('/api/client/login').send({ email: clientEmail, password: tempPassword });
    expect(login.status).toBeLessThan(400);

    const res = await clientAgent.get(path);
    expect(res.status).toBe(401);
    ANALYTICS_BODY_KEYS.forEach((k) => expect(hasKeyMatching(res.body, new RegExp(`^${k}$`))).toBe(false));
  });

  // SITUATION: session was valid, then the admin logs out.
  // CHECKS: access is revoked immediately.
  test('access is revoked after admin logout', async () => {
    expect((await agent.get('/api/admin/stats')).status).toBe(200);
    await agent.get('/api/admin/logout');
    expect((await agent.get('/api/admin/stats')).status).toBe(401);
  });

  // SITUATION: tampered session cookie.
  // CHECKS: forged cookie does not grant access.
  test('a forged session cookie is rejected', async () => {
    const res = await request(app).get('/api/admin/stats').set('Cookie', ['connect.sid=s%3Aforged.value']);
    expect(res.status).toBe(401);
  });

  // SITUATION: non-admin requests analytics with a write method.
  // CHECKS: remittance mutations are also blocked for guests.
  test('guest cannot change remittance status', async () => {
    const [item] = await listRemittances();
    const res = await request(app).put(`/api/admin/remittances/${item._id}`).send({ status: 'Completed' });
    expect(res.status).toBe(401);
    expect((await listRemittances())[0].status).toBe('Pending');
  });
});

// ================================================================ non-functional
describe('F06 · non-functional', () => {
  // SITUATION: DB failure while building stats.
  // CHECKS: friendly JSON error, no stack or driver text.
  test('stats failure returns a friendly error', async () => {
    const spy = jest.spyOn(Remittance, 'find').mockImplementationOnce(() => { throw new Error('MongoServerError: secret'); });
    const res = await agent.get('/api/admin/stats');
    spy.mockRestore();
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toMatch(/MongoServerError|secret|stack/i);
  });
});

describe('F06 · additional AC coverage', () => {
  test('AC1: lists both in-progress and completed remittances with intake time', async () => {
    const first = await createRemittanceViaApi({ amount: 111 });
    const second = await createRemittanceViaApi({ amount: 222 });
    await setStatus(first, 'Processing');
    await setStatus(second, 'Completed');

    const items = await listRemittances();
    const byId = Object.fromEntries(items.map((i) => [i._id, i]));
    expect(byId[first].status).toBe('Processing');
    expect(byId[second].status).toBe('Completed');
    items.forEach((i) => expect(Number.isNaN(Date.parse(i.createdAt))).toBe(false));
  });

  test('AC1: stats counts match the remittance statuses', async () => {
    const id = await createRemittanceViaApi();
    await createRemittanceViaApi({ amount: 200 });
    await setStatus(id, 'Completed');

    const res = await agent.get('/api/admin/stats');
    expect(res.body.remittances.byStatus).toMatchObject({ Pending: 1, Completed: 1 });
  });

  test.each(['isAnswered=true', 'isArchived=true', 'isRead=true'])(
    'AC2: inquiry filter %s with no matches returns an empty list', async (query) => {
      await newInquiry();
      const res = await agent.get(`/api/inquiries?${query}`);
      expect(res.status).toBe(200);
      expect(res.body.inquiries).toEqual([]);
    });

  test('AC3: a guest cannot create or delete remittances', async () => {
    const id = await createRemittanceViaApi();
    const create = await request(app).post('/api/admin/remittances')
      .send({ client: clientId, taxType: 'VAT', amount: 5 });
    const remove = await request(app).delete(`/api/admin/remittances/${id}`);

    expect(create.status).toBe(401);
    expect(remove.status).toBe(401);
    expect(await listRemittances()).toHaveLength(1);
  });
});
