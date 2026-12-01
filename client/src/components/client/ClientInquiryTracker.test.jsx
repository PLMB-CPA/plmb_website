import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, cleanup, fireEvent } from '@testing-library/react';
import ClientInquiryTracker from './ClientInquiryTracker';
import { reply, mockFetch, renderAt, ME } from './testUtils';

vi.mock('../../util/inquiryReply', () => ({
    formatManilaTimestamp: (v) => (v ? `time:${v}` : null),
}));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function open({ me = reply(ME), data = reply({ inquiries: [] }) } = {}) {
    const fetchFn = mockFetch({ '/api/client/me': me, '/api/client/inquiries': data, '/api/client/logout': reply({}) });
    return { ...renderAt('/client/inquiries', <ClientInquiryTracker />), fetchFn };
}
const base = { _id: '1', ticketNumber: 'INQ-0001', subject: 'VAT', message: 'Question', date: 'd1' };

describe('ClientInquiryTracker', () => {
    // AC4: unauthenticated users are redirected and see no inquiries.
    it.each([['me', 401, 'login page'], ['me', 403, 'change password page'],
        ['data', 401, 'login page'], ['data', 403, 'change password page']])(
        '%s returning %i redirects', async (which, status, page) => {
            open({ [which]: reply({}, status) });
            expect(await screen.findByText(page)).toBeTruthy();
        });

    // AC1: the client can see the reply and its timestamp in the application.
    it('shows a replied inquiry', async () => {
        open({ data: reply({ inquiries: [{ ...base, reply: 'Our answer', repliedAt: 'd2' }] }) });
        expect(await screen.findByText('Our answer')).toBeTruthy();
        expect(screen.getByText('Answered')).toBeTruthy();
        expect(screen.getByText('INQ-0001')).toBeTruthy();
        expect(screen.getByText('Submitted time:d1')).toBeTruthy();
        expect(screen.getByText('time:d2')).toBeTruthy();
    });

    // AC1: only a saved reply is shown as a reply.
    it('treats isAnswered without reply text as not replied', async () => {
        open({ data: reply({ inquiries: [{ ...base, isAnswered: true }] }) });
        expect(await screen.findByText('No reply yet')).toBeTruthy();
        expect(screen.queryByText('Reply from PLMB')).toBeNull();
    });

    it('renders markup in messages as plain text', async () => {
        const { container } = open({ data: reply({ inquiries: [{ ...base, message: '<img src=x id=bad>' }] }) });
        expect(await screen.findByText('<img src=x id=bad>')).toBeTruthy();
        expect(container.querySelector('#bad')).toBeNull();
    });

    it.each([
        ['empty list', reply({ inquiries: [] }), 'No inquiries on record.'],
        ['malformed body', reply({}), 'No inquiries on record.'],
        ['server error', reply({}, 500), 'Could not load your inquiries. Please try again later.'],
        ['network error', new Error('offline'), 'Could not reach the server. Please try again later.'],
    ])('%s', async (_name, data, text) => {
        open({ data });
        expect(await screen.findByText(text)).toBeTruthy();
    });

    it('logs out', async () => {
        open();
        fireEvent.click(await screen.findByRole('button', { name: /logout/i }));
        expect(await screen.findByText('login page')).toBeTruthy();
    });
    //bug: a 500 from /api/client/me should show an error, not the login page.
    it.fails('500 from /api/client/me should show an error', async () => {
        open({ me: reply({ error: 'x' }, 500) });
        await screen.findByText('Could not load profile.', {}, { timeout: 300 });
    });
});
