// F08 Admin Account Recovery via Email
const request = require('supertest');
const mongoose = require('mongoose');
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const { MongoMemoryServer } = require('mongodb-memory-server');

jest.mock('../../src/util/emailer', () => ({
  sendInquiryNotification: jest.fn().mockResolvedValue(),
  sendConfirmation: jest.fn().mockResolvedValue(),
  sendReply: jest.fn().mockResolvedValue(),
  sendReplyEmail: jest.fn().mockResolvedValue(),
  sendClientWelcome: jest.fn().mockResolvedValue(),
  sendAdminRecoveryEmail: jest.fn().mockResolvedValue(),
}));
jest.mock('../../src/util/emailValidator', () => ({
  isValidInquiryEmail: jest.fn().mockResolvedValue({ valid: true }),
}));

process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-session-secret';
process.env.PUBLIC_BASE_URL = 'http://localhost:3000';

const app = require('../../src/app');
const Admin = require('../../src/models/Admin');
const { sendAdminRecoveryEmail } = require('../../src/util/emailer');

const MINUTE = 60 * 1000;
const GENERIC_MESSAGE = 'If an administrator account is registered with that email, a recovery link will be sent.';
const INVALID_TOKEN_MESSAGE = 'This recovery link is invalid or has expired. Please request a new link.';

const EMAIL = 'admin@plmb.test';
const OLD_PASSWORD = 'OldPass#2026';
const NEW_PASSWORD = 'BrandNew#2027';

let mongo;
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Admin.init(); // make sure the unique email index exists
});
afterAll(async () => {
  await mongoose.connection.close();
  if (mongo) await mongo.stop();
});

let admin;
beforeEach(async () => {
  await Admin.deleteMany({});
  admin = await Admin.create({
    username: 'recoveryadmin',
    password: await bcrypt.hash(OLD_PASSWORD, 10),
    email: EMAIL,
  });
  sendAdminRecoveryEmail.mockReset().mockResolvedValue();
  process.env.PUBLIC_BASE_URL = 'http://localhost:3000';
});

// ---------- helpers ----------
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const requestRecovery = (email) => request(app).post('/api/admin/recovery/request').send({ email });
const resetWith = (token, newPassword) => request(app).post('/api/admin/recovery/reset').send({ token, newPassword });
const lastEmail = () => sendAdminRecoveryEmail.mock.calls.at(-1);
const tokenFromLastEmail = () => new URL(lastEmail()[1]).searchParams.get('token');
const adminWithResetFields = (id = admin._id) =>
  Admin.findById(id).select('+password +resetTokenHash +resetTokenExpiresAt +resetRequestedAt');
const clearCooldown = (id = admin._id) =>
  Admin.updateOne({ _id: id }, { resetRequestedAt: new Date(Date.now() - 2 * MINUTE) });

//Request a link for the fixture admin and return the raw token from the sent email.
async function issueToken() {
  const res = await requestRecovery(EMAIL);
  expect(res.status).toBe(200);
  return tokenFromLastEmail();
}


describe('F08 AC1 · recovery request for a registered admin', () => {
  // SITUATION: admin submits their registered email.
  // CHECKS: 200 + the generic confirmation; exactly one email, sent to that address.
  test('sends one recovery email and returns the generic confirmation', async () => {
    const res = await requestRecovery(EMAIL);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: GENERIC_MESSAGE });
    expect(sendAdminRecoveryEmail).toHaveBeenCalledTimes(1);
    expect(lastEmail()[0]).toBe(EMAIL);
  });

  // SITUATION: link inside the email.
  // CHECKS: points at /admin/reset-password on the configured base URL with a 64-char hex token.
  test('the emailed link targets /admin/reset-password with a 64-char hex token', async () => {
    await requestRecovery(EMAIL);
    const url = new URL(lastEmail()[1]);
    expect(url.origin).toBe('http://localhost:3000');
    expect(url.pathname).toBe('/admin/reset-password');
    expect(url.searchParams.get('token')).toMatch(/^[a-f0-9]{64}$/);
  });

  // SITUATION: admin types the email in different case / with spaces.
  // CHECKS: still matched, still emailed.
  test('matches the email case-insensitively and ignores surrounding spaces', async () => {
    const res = await requestRecovery('  ADMIN@PLMB.TEST  ');
    expect(res.status).toBe(200);
    expect(sendAdminRecoveryEmail).toHaveBeenCalledTimes(1);
  });

  // SITUATION: token is created.
  // CHECKS: only the SHA-256 hash is stored (never the raw token); expiry is ~30 minutes out.
  test('stores only the token hash and a ~30 minute expiry', async () => {
    const token = await issueToken();
    const doc = await adminWithResetFields();
    expect(doc.resetTokenHash).toBe(sha256(token));
    expect(doc.resetTokenHash).not.toBe(token);
    const ttl = doc.resetTokenExpiresAt.getTime() - Date.now();
    expect(ttl).toBeGreaterThan(29 * MINUTE);
    expect(ttl).toBeLessThanOrEqual(30 * MINUTE);
  });

  // SITUATION: any recovery response.
  // CHECKS: the raw token / hash never appears in the HTTP response.
  test('never leaks the token or hash in the response body', async () => {
    const res = await requestRecovery(EMAIL);
    const token = tokenFromLastEmail();
    const body = JSON.stringify(res.body);
    expect(body).not.toContain(token);
    expect(body).not.toContain(sha256(token));
  });

  // SITUATION: mail server is down.
  // CHECKS: admin still sees the same confirmation (no error leak), and the unsent token is removed.
  test('email delivery failure still returns the generic confirmation and clears the token', async () => {
    sendAdminRecoveryEmail.mockRejectedValueOnce(new Error('SMTP connection refused'));
    const res = await requestRecovery(EMAIL);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: GENERIC_MESSAGE });
    expect(JSON.stringify(res.body)).not.toMatch(/SMTP|refused/i);
    const doc = await adminWithResetFields();
    expect(doc.resetTokenHash).toBeFalsy();
  });

  // SITUATION: admin requests a second link after the 1-minute cooldown.
  // CHECKS: the newer token works and the older one is dead.
  test('a new request after the cooldown replaces the previous token', async () => {
    const first = await issueToken();
    await clearCooldown();
    const second = await issueToken();
    expect(second).not.toBe(first);
    expect((await resetWith(first, NEW_PASSWORD)).status).toBe(400);
    expect((await resetWith(second, NEW_PASSWORD)).status).toBe(200);
  });

  // SITUATION: admin double-clicks / re-submits within the 1-minute cooldown.
  // CHECKS (documents current behaviour): same confirmation, but NO second email is sent.
  test('a repeat request inside the cooldown returns the same message but sends no second email', async () => {
    await requestRecovery(EMAIL);
    const res = await requestRecovery(EMAIL);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: GENERIC_MESSAGE });
    expect(sendAdminRecoveryEmail).toHaveBeenCalledTimes(1);
  });

  // SITUATION: malformed input.
  // CHECKS: 400 with a friendly message, no email, no stack/server details.
  test.each([
    ['missing email', {}],
    ['empty string', { email: '' }],
    ['no @ sign', { email: 'not-an-email' }],
    ['no domain dot', { email: 'a@b' }],
    ['number instead of string', { email: 12345 }],
    ['object (NoSQL injection attempt)', { email: { $ne: null } }],
    ['over 254 characters', { email: `${'a'.repeat(250)}@x.com` }],
  ])('rejects %s with a friendly 400', async (_label, body) => {
    const res = await request(app).post('/api/admin/recovery/request').send(body);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Please enter a valid email address.');
    expect(JSON.stringify(res.body)).not.toMatch(/stack|MongoServerError|TypeError|at \w+ \(/i);
    expect(sendAdminRecoveryEmail).not.toHaveBeenCalled();
  });

  // SITUATION: admin account exists but has no email saved (the default).
  // CHECKS: submitting a blank email must not match it.
  test('an admin with no email on file cannot be matched by a blank email', async () => {
    await Admin.create({ username: 'noemailadmin', password: 'x' });
    const res = await requestRecovery('');
    expect(res.status).toBe(400);
    expect(sendAdminRecoveryEmail).not.toHaveBeenCalled();
  });

  // SITUATION: deployment is missing PUBLIC_BASE_URL.
  // CHECKS (KNOWN RISK, documents current behaviour): endpoint still answers 200 with the generic
  // message but NO email is sent, so recovery silently never works. Verify the env var on the live site.
  test('KNOWN RISK: missing PUBLIC_BASE_URL silently sends no email', async () => {
    delete process.env.PUBLIC_BASE_URL;
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const res = await requestRecovery(EMAIL);
    errSpy.mockRestore();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: GENERIC_MESSAGE });
    expect(sendAdminRecoveryEmail).not.toHaveBeenCalled();
  });
});

// ================================================================ AC3
describe('F08 AC3 · unknown email must look identical to a known one', () => {
  // SITUATION: email that belongs to no admin.
  // CHECKS: same status + same body as the registered case; nothing is sent.
  test('returns the same confirmation as a registered email and sends nothing', async () => {
    const known = await requestRecovery(EMAIL);
    sendAdminRecoveryEmail.mockClear();
    const unknown = await requestRecovery('nobody@plmb.test');

    expect(unknown.status).toBe(known.status);
    expect(unknown.body).toEqual(known.body);
    expect(unknown.body).toEqual({ message: GENERIC_MESSAGE });
    expect(sendAdminRecoveryEmail).not.toHaveBeenCalled();
  });

  // SITUATION: compare headers that could differ between the two paths.
  // CHECKS: same content-type; response never says "not found / no account".
  test('does not reveal account existence through wording or content-type', async () => {
    const known = await requestRecovery(EMAIL);
    const unknown = await requestRecovery('nobody@plmb.test');
    expect(unknown.headers['content-type']).toBe(known.headers['content-type']);
    expect(JSON.stringify(unknown.body)).not.toMatch(/not found|no account|doesn't exist|does not exist|unknown/i);
  });

  // SITUATION: known email but mail delivery fails vs. unknown email.
  // CHECKS: both still look identical.
  test('known-email delivery failure is indistinguishable from an unknown email', async () => {
    sendAdminRecoveryEmail.mockRejectedValueOnce(new Error('boom'));
    const knownButFailed = await requestRecovery(EMAIL);
    const unknown = await requestRecovery('nobody@plmb.test');
    expect(knownButFailed.status).toBe(unknown.status);
    expect(knownButFailed.body).toEqual(unknown.body);
  });

  // SITUATION: unknown email.
  // CHECKS: no token is written to any admin.
  test('does not create a token for any existing admin', async () => {
    await requestRecovery('nobody@plmb.test');
    const doc = await adminWithResetFields();
    expect(doc.resetTokenHash).toBeFalsy();
  });
});

// ================================================================ AC2 
describe('F08 AC2 · invalid, expired or used token', () => {
  const expectInvalid = (res) => {
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_RECOVERY_TOKEN');
    expect(res.body.error).toBe(INVALID_TOKEN_MESSAGE);
    expect(res.body.error).toMatch(/request a new link/i); // tells the admin what to do next
    expect(JSON.stringify(res.body)).not.toMatch(/stack|MongoServerError|TypeError|at \w+ \(/i);
  };

  // SITUATION: well-formed token that was never issued.
  test('rejects a token that was never issued', async () => {
    expectInvalid(await resetWith('a'.repeat(64), NEW_PASSWORD));
  });

  // SITUATION: garbage / malformed / injected tokens.
  test.each([
    ['missing', undefined],
    ['empty', ''],
    ['too short', 'abc123'],
    ['uppercase hex', 'A'.repeat(64)],
    ['non-hex characters', 'z'.repeat(64)],
    ['number', 12345],
    ['object (NoSQL injection attempt)', { $ne: null }],
  ])('rejects a %s token', async (_label, token) => {
    const res = await resetWith(token, NEW_PASSWORD);
    expectInvalid(res);
    expect((await adminWithResetFields()).password).not.toBeFalsy();
    expect(await bcrypt.compare(OLD_PASSWORD, (await adminWithResetFields()).password)).toBe(true);
  });

  // SITUATION: token is older than 30 minutes.
  // CHECKS: rejected and the password is untouched.
  test('rejects an expired token and leaves the password unchanged', async () => {
    const token = await issueToken();
    await Admin.updateOne({ _id: admin._id }, { resetTokenExpiresAt: new Date(Date.now() - 1000) });
    expectInvalid(await resetWith(token, NEW_PASSWORD));
    expect(await bcrypt.compare(OLD_PASSWORD, (await adminWithResetFields()).password)).toBe(true);
  });

  // SITUATION: token was already used once.
  // CHECKS: the second attempt is rejected with the same message as any other bad token.
  test('rejects a token that has already been used', async () => {
    const token = await issueToken();
    expect((await resetWith(token, NEW_PASSWORD)).status).toBe(200);
    expectInvalid(await resetWith(token, 'Another#Pass2028'));
    expect(await bcrypt.compare(NEW_PASSWORD, (await adminWithResetFields()).password)).toBe(true);
  });

  // SITUATION: expired vs. used vs. never-issued.
  // CHECKS: all three give byte-identical responses (nothing to learn about token state).
  test('expired, used and unknown tokens return identical responses', async () => {
    const expiredToken = await issueToken();
    await Admin.updateOne({ _id: admin._id }, { resetTokenExpiresAt: new Date(Date.now() - 1000) });
    const expired = await resetWith(expiredToken, NEW_PASSWORD);

    await clearCooldown();
    const usedToken = await issueToken();
    await resetWith(usedToken, NEW_PASSWORD);
    const used = await resetWith(usedToken, NEW_PASSWORD);

    const unknown = await resetWith('b'.repeat(64), NEW_PASSWORD);
    expect(expired.body).toEqual(used.body);
    expect(used.body).toEqual(unknown.body);
  });

  // SITUATION: admin gets a fresh link after a bad one.
  // CHECKS: "request a new token" actually works (cooldown cleared) and the new token is valid.
  test('a new link can be requested after an expired token', async () => {
    const old = await issueToken();
    await Admin.updateOne({ _id: admin._id }, { resetTokenExpiresAt: new Date(Date.now() - 1000), resetRequestedAt: new Date(Date.now() - 2 * MINUTE) });
    expectInvalid(await resetWith(old, NEW_PASSWORD));
    const fresh = await issueToken();
    expect((await resetWith(fresh, NEW_PASSWORD)).status).toBe(200);
  });
});

// ================================================================ reset happy path + password rules
describe('F08 · resetting the password with a valid token', () => {
  // SITUATION: valid token + strong password.
  // CHECKS: 200, password hashed & changed, token fields cleared.
  test('updates the password and consumes the token', async () => {
    const token = await issueToken();
    const res = await resetWith(token, NEW_PASSWORD);
    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Password reset successfully. You can now log in.');

    const doc = await adminWithResetFields();
    expect(doc.password).not.toBe(NEW_PASSWORD);
    expect(await bcrypt.compare(NEW_PASSWORD, doc.password)).toBe(true);
    expect(doc.resetTokenHash).toBeFalsy();
    expect(doc.resetTokenExpiresAt).toBeFalsy();
  });

  // SITUATION: after a successful reset.
  // CHECKS: new password logs in, old password does not.
  test('the new password works for login and the old one no longer does', async () => {
    const token = await issueToken();
    await resetWith(token, NEW_PASSWORD);

    const good = await request(app).post('/api/admin/login').send({ username: 'recoveryadmin', password: NEW_PASSWORD });
    const bad = await request(app).post('/api/admin/login').send({ username: 'recoveryadmin', password: OLD_PASSWORD });
    expect(good.status).toBe(200);
    expect(bad.status).toBeGreaterThanOrEqual(400);
  });

  // SITUATION: reset succeeds.
  // CHECKS: it must NOT log the user in automatically.
  test('does not create a logged-in session', async () => {
    const agent = request.agent(app);
    const token = await issueToken();
    await agent.post('/api/admin/recovery/reset').send({ token, newPassword: NEW_PASSWORD });
    expect((await agent.get('/api/admin/me')).status).toBe(401);
  });

  // SITUATION: weak / missing / same-as-current password with a VALID token.
  // CHECKS: 400 with the rule that failed; token is NOT burned so the admin can retry.
  test.each([
    ['too short', 'Ab#1', /at least 10 characters/i],
    ['no special character', 'NoSpecial2026', /special character/i],
    ['no capital letter', 'nocapital#2026', /capitalized letter/i],
    ['no number', 'NoNumber#Here', /number/i],
  ])('rejects a password that is %s and keeps the token usable', async (_label, pw, expected) => {
    const token = await issueToken();
    const res = await resetWith(token, pw);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(expected);
    expect(res.body.code).toBeUndefined(); // not reported as a token problem
    expect((await resetWith(token, NEW_PASSWORD)).status).toBe(200); // retry works
  });

  test('rejects a missing newPassword without burning the token', async () => {
    const token = await issueToken();
    const res = await resetWith(token, undefined);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Please enter a new password.');
    expect((await resetWith(token, NEW_PASSWORD)).status).toBe(200);
  });

  test('rejects a new password identical to the current one', async () => {
    const token = await issueToken();
    const res = await resetWith(token, OLD_PASSWORD);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/different from your current password/i);
  });

  // SITUATION: two admins both request recovery.
  // CHECKS: A's token only changes A's password.
  test("one admin's token cannot reset another admin's password", async () => {
    const other = await Admin.create({ username: 'secondadmin', password: await bcrypt.hash('Other#Pass2026', 10), email: 'second@plmb.test' });
    const tokenA = await issueToken();
    await requestRecovery('second@plmb.test');
    await resetWith(tokenA, NEW_PASSWORD);

    expect(await bcrypt.compare('Other#Pass2026', (await adminWithResetFields(other._id)).password)).toBe(true);
  });
});

// ================================================================ non-functional
describe('F08 · non-functional', () => {
  // SITUATION: recovery endpoints are used by logged-OUT admins.
  // CHECKS: they are reachable without a session (not 401/403) — they must be, by design.
  test('recovery endpoints are reachable without a session', async () => {
    expect((await requestRecovery(EMAIL)).status).not.toBe(401);
    expect((await resetWith('a'.repeat(64), NEW_PASSWORD)).status).not.toBe(401);
  });

  // SITUATION: unexpected DB failure during reset.
  // CHECKS: friendly 500 message only — no stack, no driver error text.
  test('a server error during reset returns a friendly message', async () => {
    const token = await issueToken();
    const spy = jest.spyOn(Admin, 'findOne').mockImplementationOnce(() => { throw new Error('MongoServerError: secret internals'); });
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const res = await resetWith(token, NEW_PASSWORD);
    spy.mockRestore();
    console.error.mockRestore();
    expect(res.status).toBe(500);
    expect(res.body.error).toBe('Unable to reset your password. Please try again.');
    expect(JSON.stringify(res.body)).not.toMatch(/MongoServerError|secret internals|stack/i);
  });

  // SITUATION: unexpected DB failure during request.
  // CHECKS: still the generic 200 (no error that could hint whether the account exists).
  test('a server error during request still returns the generic confirmation', async () => {
    const spy = jest.spyOn(Admin, 'find').mockImplementationOnce(() => { throw new Error('db down'); });
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const res = await requestRecovery(EMAIL);
    spy.mockRestore();
    console.error.mockRestore();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: GENERIC_MESSAGE });
  });
});
