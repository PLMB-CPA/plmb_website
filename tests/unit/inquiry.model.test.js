// Schema validation only (validateSync), no database needed.
const Inquiry = require('../../src/models/Inquiry');

const valid = {
  firstName: 'Ana', lastName: 'Cruz', businessName: 'Cruz Trading', email: 'ana@example.com',
  industrySector: 'Retail', category: 'Tax Services', subject: 'VAT', message: 'Help with VAT.',
};
const errorsFor = (overrides) => new Inquiry({ ...valid, ...overrides }).validateSync()?.errors || {};

describe('Inquiry model', () => {
  test('accepts a valid inquiry', () => {
    expect(new Inquiry(valid).validateSync()).toBeUndefined();
  });

  test.each(['firstName', 'lastName', 'businessName', 'email', 'industrySector', 'category', 'subject', 'message'])(
    '%s is required', (field) => {
      expect(errorsFor({ [field]: undefined })[field].kind).toBe('required');
    });

  test.each(['firstName', 'lastName', 'businessName', 'email', 'subject', 'message'])(
    'whitespace-only %s is rejected', (field) => {
      expect(errorsFor({ [field]: '   ' })[field]).toBeDefined();
    });

  test('trims text fields', () => {
    const doc = new Inquiry({ ...valid, firstName: '  Ana  ', number: ' 0917 ' });
    expect(doc.firstName).toBe('Ana');
    expect(doc.number).toBe('0917');
  });

  test('number is optional', () => {
    expect(errorsFor({ number: undefined }).number).toBeUndefined();
  });

  test.each(['Healthcare', 'Real Estate', 'Retail', 'Professional Services', 'Non-Profit', 'Other'])(
    'accepts industry sector %s', (industrySector) => {
      expect(errorsFor({ industrySector }).industrySector).toBeUndefined();
    });

  test.each([
    'New Client General Inquiry', 'Audit & Assurance', 'Tax Services', 'Accounting & Bookkeeping',
    'Business Advisory', 'Payroll Services', 'Billing Concerns', 'Comments & Complaints', 'Other',
  ])('accepts category %s', (category) => {
    expect(errorsFor({ category }).category).toBeUndefined();
  });

  test.each(['industrySector', 'category', 'status'])('rejects an unknown %s', (field) => {
    expect(errorsFor({ [field]: 'Nope' })[field].kind).toBe('enum');
  });

  test('has correct defaults', () => {
    const doc = new Inquiry(valid);
    expect(doc).toMatchObject({
      reply: null, repliedAt: null, responseTimeMinutes: null, status: 'new',
      isRead: false, isAnswered: false, isArchived: false, emailNotificationFailed: false,
    });
    expect(doc.date).toBeInstanceOf(Date);
  });

  test('rejects a negative response time', () => {
    expect(errorsFor({ responseTimeMinutes: -1 }).responseTimeMinutes.kind).toBe('min');
  });

  // Known gaps. test.failing passes while the gap exists and fails once it is fixed.
  test.failing('GAP: ticketNumber should be unique', () => {
    expect(Inquiry.schema.path('ticketNumber').options.unique).toBe(true);
  });

  test.failing('GAP: message should have a maximum length', () => {
    expect(errorsFor({ message: 'a'.repeat(100000) }).message).toBeDefined();
  });
});
