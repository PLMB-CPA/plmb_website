const express = require('express');
const request = require('supertest');

// Every guard and handler is faked, so this file only checks the route wiring.
jest.mock('../../src/middleware/auth', () => {
  const guard = (name) => (req, res, next) => {
    if (req.headers['x-role'] === name) return next();
    return res.status(401).json({ blockedBy: name });
  };
  return {
    requireAuth: guard('requireAuth'),
    requireMainAdmin: guard('requireMainAdmin'),
    requireAdminPage: guard('requireAdminPage'),
    requireClient: guard('requireClient'),
    requireClientLogin: guard('requireClientLogin'),
  };
});

const mockHandlers = (prefix) =>
  new Proxy({}, {
    get: (cache, name) => {
      if (!cache[name]) cache[name] = (req, res) => res.json({ handler: `${prefix}.${name}` });
      return cache[name];
    },
  });

jest.mock('../../src/controllers/admin_controller', () => mockHandlers('admin'));
jest.mock('../../src/controllers/client_controller', () => mockHandlers('client'));
jest.mock('../../src/controllers/inquiry_controller', () => mockHandlers('inquiry'));
jest.mock('../../src/controllers/newsletter_controller', () => mockHandlers('newsletter'));
jest.mock('../../src/controllers/subscriber_controller', () => mockHandlers('subscriber'));
jest.mock('../../src/controllers/remittance_controller', () => mockHandlers('remittance'));

const router = require('../../src/routes/index');
const app = express();
app.use(express.json());
app.use('/api', router);

const call = (method, path, role) => {
  const req = request(app)[method](`/api${path}`);
  return role ? req.set('x-role', role) : req;
};

describe('public routes', () => {
  test.each([
    ['post', '/inquiries', 'inquiry.createInquiry'],
    ['get', '/announcements', 'newsletter.getPublishedNewsletters'],
    ['get', '/newsletter/abc', 'newsletter.getNewsletterById'],
    ['post', '/subscribers', 'subscriber.createSubscriber'],
    ['get', '/unsubscribe/tok', 'subscriber.unsubscribe'],
    ['post', '/admin/login', 'admin.postAdminLogin'],
    ['get', '/admin/logout', 'admin.getAdminLogout'],
    ['post', '/client/login', 'client.loginClient'],
    ['post', '/client/logout', 'client.logoutClient'],
    ['post', '/client/recovery/request', 'client.requestClientRecovery'],
    ['post', '/client/recovery/reset', 'client.resetClientPassword'],
  ])('%s %s -> %s', async (method, path, handler) => {
    const res = await call(method, path);
    expect(res.status).toBe(200);
    expect(res.body.handler).toBe(handler);
  });
});

// AC4: viewing (GET /inquiries, /inquiries/:id) and replying (POST /inquiries/:id/reply)
// must be blocked without admin access. The guard is faked here, so this proves the
// route wiring only, not the real middleware.
describe.each([
  ['requireAuth', [
    ['post', '/inquiries/1/reply', 'inquiry.replyToInquiry'],
    ['get', '/inquiries', 'inquiry.getInquiries'],
    ['get', '/inquiries/stats', 'inquiry.getInquiryStats'],
    ['get', '/inquiries/1', 'inquiry.getInquiryById'],
    ['patch', '/inquiries/1', 'inquiry.updateInquiry'],
    ['delete', '/inquiries/1', 'inquiry.deleteInquiry'],
    ['get', '/announcements/all', 'newsletter.getAllNewsletters'],
    ['get', '/announcements/1', 'newsletter.getNewsletterById'],
    ['post', '/announcements', 'newsletter.createNewsletter'],
    ['patch', '/announcements/1', 'newsletter.updateNewsletter'],
    ['delete', '/announcements/1', 'newsletter.deleteNewsletter'],
    ['get', '/admin/subscribers', 'subscriber.getSubscribers'],
    ['get', '/admin/remittances', 'remittance.getAdminRemittances'],
    ['post', '/admin/remittances', 'remittance.addRemittanceRecord'],
    ['put', '/admin/remittances/1', 'remittance.updateRemittanceStatus'],
    ['delete', '/admin/remittances/1', 'remittance.deleteRemittance'],
    ['get', '/admin/me', 'admin.getCurrentAdmin'],
    ['put', '/admin/me', 'admin.updateCurrentAdmin'],
    ['put', '/admin/me/password', 'admin.changeOwnPassword'],
    ['put', '/admin/me/preferences', 'admin.updatePreferences'],
    ['post', '/admin/clients', 'client.createClient'],
    ['get', '/admin/clients', 'client.getClients'],
  ]],
  ['requireMainAdmin', [
    ['post', '/admin/users', 'admin.addAdmin'],
    ['get', '/admin/users', 'admin.getAdmins'],
    ['delete', '/admin/users/1', 'admin.deleteAdmin'],
    ['put', '/admin/users/1/password', 'admin.changeAdminPassword'],
    ['put', '/admin/users/1/main', 'admin.setMainAdmin'],
  ]],
  ['requireClient', [
    ['get', '/client/remittances', 'remittance.getClientRemittances'],
    ['get', '/client/inquiries', 'inquiry.getClientInquiries'],
    ['get', '/client/me', 'client.getCurrentClient'],
  ]],
  ['requireClientLogin', [
    ['put', '/client/password', 'client.changeClientPassword'],
  ]],
])('routes guarded by %s', (guard, routes) => {
  test.each(routes)('%s %s is blocked without the role', async (method, path) => {
    const res = await call(method, path);
    expect(res.status).toBe(401);
    expect(res.body.blockedBy).toBe(guard);
  });

  test.each(routes)('%s %s reaches %s', async (method, path, handler) => {
    const res = await call(method, path, guard);
    expect(res.body.handler).toBe(handler);
  });
});
