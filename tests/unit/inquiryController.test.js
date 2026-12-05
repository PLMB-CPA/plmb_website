jest.mock('../../src/models/Inquiry', () => ({
  find: jest.fn(), findById: jest.fn(), create: jest.fn(),
  findByIdAndUpdate: jest.fn(), findByIdAndDelete: jest.fn(),
}));
jest.mock('../../src/models/Client', () => ({ findById: jest.fn() }));
jest.mock('../../src/util/emailer', () => ({
  sendInquiryNotification: jest.fn(), sendConfirmation: jest.fn(), sendReplyEmail: jest.fn(),
}));
jest.mock('../../src/util/emailValidator', () => ({ isValidInquiryEmail: jest.fn() }));
jest.mock('../../src/util/inquiryMetrics', () => ({
  inquiryStatus: jest.fn((i) => i.status),
  responseTimeMinutes: jest.fn((i) => i.responseTimeMinutes ?? null),
  isOverdue: jest.fn((i) => Boolean(i.overdue)),
  serializeInquiry: jest.fn((i) => ({ ...i, serialized: true })),
}));

const Inquiry = require('../../src/models/Inquiry');
const Client = require('../../src/models/Client');
const emailer = require('../../src/util/emailer');
const { isValidInquiryEmail } = require('../../src/util/emailValidator');
const c = require('../../src/controllers/inquiry_controller');

const ID = '507f1f77bcf86cd799439011';
const mockRes = () => {
  const res = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
};
const run = async (handler, req = {}) => {
  const res = mockRes();
  await handler({ params: {}, query: {}, body: {}, session: {}, ...req }, res);
  return { status: res.status.mock.calls[0]?.[0], body: res.json.mock.calls[0]?.[0] };
};
const tickets = (...numbers) =>
  Inquiry.find.mockReturnValue({ lean: () => Promise.resolve(numbers.map((ticketNumber) => ({ ticketNumber }))) });

beforeEach(() => {
  jest.resetAllMocks();
  const metrics = require('../../src/util/inquiryMetrics');
  metrics.inquiryStatus.mockImplementation((i) => i.status);
  metrics.responseTimeMinutes.mockImplementation((i) => i.responseTimeMinutes ?? null);
  metrics.isOverdue.mockImplementation((i) => Boolean(i.overdue));
  metrics.serializeInquiry.mockImplementation((i) => ({ ...i, serialized: true }));
  emailer.sendInquiryNotification.mockResolvedValue();
  emailer.sendConfirmation.mockResolvedValue();
  emailer.sendReplyEmail.mockResolvedValue();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe('createInquiry (F05)', () => {
  const body = { firstName: 'Ana', email: 'ana@example.com', subject: 'VAT' };
  beforeEach(() => {
    isValidInquiryEmail.mockResolvedValue({ valid: true });
    tickets();
    Inquiry.create.mockImplementation(async (d) => d);
  });

  test('400 with the validator reason, nothing saved or sent', async () => {
    isValidInquiryEmail.mockResolvedValue({ valid: false, reason: 'Bad email' });
    const r = await run(c.createInquiry, { body });
    expect(r).toEqual({ status: 400, body: { error: 'Bad email' } });
    expect(Inquiry.create).not.toHaveBeenCalled();
    expect(emailer.sendConfirmation).not.toHaveBeenCalled();
  });

  test('201 and both emails on success', async () => {
    const r = await run(c.createInquiry, { body });
    expect(r.status).toBe(201);
    expect(r.body.confirmationEmailSent).toBe(true);
    expect(emailer.sendConfirmation).toHaveBeenCalledWith(r.body.inquiry);
    expect(emailer.sendInquiryNotification).toHaveBeenCalledWith(r.body.inquiry);
  });

  test.each([
    [[], 'INQ-0001'],
    [['INQ-0002', 'INQ-0009', 'INQ-0003'], 'INQ-0010'],
    [['junk', undefined, 'INQ-0004'], 'INQ-0005'],
    [['INQ-9999'], 'INQ-10000'],
  ])('ticket after %j is %s', async (existing, expected) => {
    tickets(...existing);
    const r = await run(c.createInquiry, { body });
    expect(r.body.inquiry.ticketNumber).toBe(expected);
  });

  test('ignores server-controlled fields sent by the public', async () => {
    await run(c.createInquiry, { body: { ...body, isAnswered: true, reply: 'x', status: 'answered', ticketNumber: 'HACK' } });
    const saved = Inquiry.create.mock.calls[0][0];
    expect(saved).not.toHaveProperty('isAnswered');
    expect(saved).not.toHaveProperty('reply');
    expect(saved).not.toHaveProperty('status');
    expect(saved.ticketNumber).toBe('INQ-0001');
    expect(saved).not.toHaveProperty('number');
  });

  test('still 201 when the confirmation email fails', async () => {
    emailer.sendConfirmation.mockRejectedValue(new Error('smtp'));
    const r = await run(c.createInquiry, { body });
    expect(r.status).toBe(201);
    expect(r.body.confirmationEmailSent).toBe(false);
  });

  test('admin notification failure does not affect the response', async () => {
    emailer.sendInquiryNotification.mockRejectedValue(new Error('smtp'));
    const r = await run(c.createInquiry, { body });
    expect(r.body.confirmationEmailSent).toBe(true);
  });

  test('400 when saving fails, no emails', async () => {
    Inquiry.create.mockRejectedValue(new Error('validation'));
    const r = await run(c.createInquiry, { body });
    expect(r.status).toBe(400);
    expect(emailer.sendConfirmation).not.toHaveBeenCalled();
  });

  test.failing('BUG: simultaneous submissions should get different ticket numbers', async () => {
    const [a, b] = await Promise.all([run(c.createInquiry, { body }), run(c.createInquiry, { body })]);
    expect(a.body.inquiry.ticketNumber).not.toBe(b.body.inquiry.ticketNumber);
  });
});

describe('getInquiries (F03)', () => {
  beforeEach(() => Inquiry.find.mockReturnValue({ sort: jest.fn().mockResolvedValue([{ _id: 1 }]) }));

  test('no filters by default, results serialized', async () => {
    const r = await run(c.getInquiries);
    expect(Inquiry.find).toHaveBeenCalledWith({});
    expect(r.body.inquiries).toEqual([{ _id: 1, serialized: true }]);
  });

  test('converts query strings to boolean filters', async () => {
    await run(c.getInquiries, { query: { isArchived: 'false', isRead: 'true', isAnswered: 'true' } });
    expect(Inquiry.find).toHaveBeenCalledWith({ isArchived: false, isRead: true, isAnswered: true });
  });

  test('sorts oldest first', async () => {
    const sort = jest.fn().mockResolvedValue([]);
    Inquiry.find.mockReturnValue({ sort });
    await run(c.getInquiries);
    expect(sort).toHaveBeenCalledWith({ date: 1 });
  });

  test('400 on database error', async () => {
    Inquiry.find.mockReturnValue({ sort: jest.fn().mockRejectedValue(new Error('db')) });
    expect((await run(c.getInquiries)).status).toBe(400);
  });
});

describe.each([
  ['getInquiryById', 'findById'],
  ['updateInquiry', 'findByIdAndUpdate'],
  ['deleteInquiry', 'findByIdAndDelete'],
])('%s', (handler, method) => {
  test('200 when found', async () => {
    Inquiry[method].mockResolvedValue({ _id: ID });
    expect((await run(c[handler], { params: { id: ID } })).status).toBe(200);
  });
  // Supports AC1: a reply needs an existing inquiry.
  test('404 when missing', async () => {
    Inquiry[method].mockResolvedValue(null);
    expect((await run(c[handler], { params: { id: ID } })).status).toBe(404);
  });
  test('400 when the query throws', async () => {
    Inquiry[method].mockRejectedValue(new Error('cast'));
    expect((await run(c[handler], { params: { id: 'bad' } })).status).toBe(400);
  });
});

describe('updateInquiry allow-list', () => {
  test('only passes the status flags, plus readAt set by the server', async () => {
    Inquiry.findById.mockReturnValue({ lean: () => Promise.resolve({ readAt: null }) });
    Inquiry.findByIdAndUpdate.mockResolvedValue({});
    await run(c.updateInquiry, { params: { id: ID }, body: { isRead: true, isArchived: false, reply: 'x', email: 'x@y.z' } });
    expect(Inquiry.findByIdAndUpdate).toHaveBeenCalledWith(ID, { isRead: true, isArchived: false, readAt: expect.any(Date) }, { new: true });
  });
});

// USER STORY: admin replies to client inquiries in the application.
describe('replyToInquiry', () => {
  const doc = (extra) => ({ date: new Date(Date.now() - 90 * 60000), repliedAt: null, save: jest.fn().mockResolvedValue(), ...extra });
  const reply = (text, id = ID) => run(c.replyToInquiry, { params: { id }, body: { reply: text } });

  // AC2: Given an admin viewing an inquiry, when the reply is empty or not text,
  // then it is not saved or sent and an error is returned.
  test.each([undefined, '', '   ', 123])('400 for reply %p', async (text) => {
    expect((await reply(text)).status).toBe(400);
    expect(Inquiry.findById).not.toHaveBeenCalled();
  });

  // AC2: replies over the input limit are rejected; the limit itself is allowed.
  test('accepts exactly 10,000 characters, rejects 10,001', async () => {
    Inquiry.findById.mockResolvedValue(doc());
    expect((await reply('a'.repeat(10000))).status).toBe(200);
    expect((await reply('a'.repeat(10001))).status).toBe(400);
  });

  // AC2: invalid input (bad inquiry ID) is rejected.
  test('400 for an invalid id', async () => {
    expect((await reply('Hi', 'bad')).status).toBe(400);
  });

  test('404 when missing', async () => {
    Inquiry.findById.mockResolvedValue(null);
    expect((await reply('Hi')).status).toBe(404);
  });

  // AC1: only one reply per inquiry, so a second one is not sent.
  test('409 when already replied, no email', async () => {
    Inquiry.findById.mockResolvedValue(doc({ repliedAt: new Date() }));
    expect((await reply('Hi')).status).toBe(409);
    expect(emailer.sendReplyEmail).not.toHaveBeenCalled();
  });

  // AC1: a valid reply is saved, marked answered, and the client email is triggered.
  test('saves the trimmed reply and marks it answered', async () => {
    const inquiry = doc();
    Inquiry.findById.mockResolvedValue(inquiry);
    const r = await reply('  Hello  ');
    expect(inquiry).toMatchObject({ reply: 'Hello', isAnswered: true, status: 'answered', responseTimeMinutes: 90 });
    expect(emailer.sendReplyEmail).toHaveBeenCalledWith(inquiry, 'Hello');
    expect(r.body.emailNotificationFailed).toBe(false);
  });

  // Supports AC1: the reply timing data stays valid.
  test('response time is never negative', async () => {
    const inquiry = doc({ date: new Date(Date.now() + 600000) });
    Inquiry.findById.mockResolvedValue(inquiry);
    await reply('Hi');
    expect(inquiry.responseTimeMinutes).toBe(0);
  });

  test.each([
    // AC3: when the email fails, the reply is kept, the failure is recorded,
    // and the admin is told it was saved but not emailed.
    ['EAUTH', 'could not sign in'],
    ...['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS', 'ECONNREFUSED', 'ENOTFOUND', 'ECONNRESET']
      .map((code) => [code, 'could not be reached']),
    ['EENVELOPE', 'address was rejected'],
    ['OTHER', 'unexpected email error'],
  ])('email error %s keeps the reply and explains why', async (code, text) => {
    const inquiry = doc();
    Inquiry.findById.mockResolvedValue(inquiry);
    emailer.sendReplyEmail.mockRejectedValue(Object.assign(new Error('x'), { code }));
    const r = await reply('Hi');
    expect(r.status).toBe(200);
    expect(r.body.message).toContain(text);
    expect(inquiry.emailNotificationFailed).toBe(true);
    expect(inquiry.save).toHaveBeenCalledTimes(2);
  });

  // AC1 failure case: if saving fails, no email is sent and no internal details leak.
  test('500 without internal details when saving fails', async () => {
    Inquiry.findById.mockResolvedValue(doc({ save: jest.fn().mockRejectedValue(new Error('secret')) }));
    const r = await reply('Hi');
    expect(r).toEqual({ status: 500, body: { error: 'Unable to send reply. Please try again.' } });
    expect(emailer.sendReplyEmail).not.toHaveBeenCalled();
  });

  // AC1 known bug: simultaneous submissions can email the client twice.
  test.failing('BUG: two simultaneous replies should send only one email', async () => {
    Inquiry.findById.mockImplementation(async () => doc()); // each request reads the unreplied record
    await Promise.all([reply('A'), reply('B')]);
    expect(emailer.sendReplyEmail).toHaveBeenCalledTimes(1);
  });
});

describe('getInquiryStats (F03)', () => {
  test('counts by status, excluding archived from active counts', async () => {
    Inquiry.find.mockResolvedValue([
      { status: 'new', overdue: true },
      { status: 'in_progress' },
      { status: 'answered', repliedAt: new Date(), responseTimeMinutes: 10 },
      { status: 'answered', repliedAt: new Date(), responseTimeMinutes: 21, isArchived: true },
    ]);
    const r = await run(c.getInquiryStats);
    expect(r.body.stats).toEqual({
      total: 4, new: 1, inProgress: 1, answered: 1, archived: 1, overdue: 1, replied: 2,
      averageResponseTimeMinutes: 16,
    });
  });

  test('average is null with no data', async () => {
    Inquiry.find.mockResolvedValue([]);
    expect((await run(c.getInquiryStats)).body.stats.averageResponseTimeMinutes).toBeNull();
  });

  test('500 on database error', async () => {
    Inquiry.find.mockRejectedValue(new Error('db'));
    expect((await run(c.getInquiryStats)).status).toBe(500);
  });
});

// AC1: the reply is made available to the client in the application.
describe('getClientInquiries', () => {
  const asClient = (client) => Client.findById.mockReturnValue({ select: jest.fn().mockResolvedValue(client) });
  const chain = (result) => {
    const q = {};
    for (const m of ['collation', 'select', 'sort']) q[m] = jest.fn(() => q);
    q.lean = jest.fn(() => result);
    Inquiry.find.mockReturnValue(q);
    return q;
  };

  // AC4: unknown users get no inquiry data.
  test('401 when the session client does not exist', async () => {
    asClient(null);
    expect((await run(c.getClientInquiries)).status).toBe(401);
    expect(Inquiry.find).not.toHaveBeenCalled();
  });

  // AC1 + AC4: a client gets reply fields for their own email only.
  test('uses the session identity and ignores request input (IDOR)', async () => {
    asClient({ email: 'me@example.com' });
    const q = chain(Promise.resolve([]));
    await run(c.getClientInquiries, {
      session: { clientId: 'mine' }, query: { email: 'other@x.com' }, body: { clientId: 'other' },
    });
    expect(Client.findById).toHaveBeenCalledWith('mine');
    expect(Inquiry.find).toHaveBeenCalledWith({ email: 'me@example.com' });
    expect(q.collation).toHaveBeenCalledWith({ locale: 'en', strength: 2 });
    expect(q.select).toHaveBeenCalledWith('ticketNumber subject message date reply repliedAt isAnswered');
    expect(q.sort).toHaveBeenCalledWith({ date: -1 });
  });

  test('500 on database error', async () => {
    asClient({ email: 'me@example.com' });
    chain(Promise.reject(new Error('db')));
    expect((await run(c.getClientInquiries)).status).toBe(500);
  });
});
