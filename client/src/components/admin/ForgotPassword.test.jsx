import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import ForgotPassword from './ForgotPassword.jsx';

const GENERIC = 'If an administrator account is registered with that email, a recovery link will be sent.';
const respond = (data, ok = true) => Promise.resolve({ ok, json: async () => data });
const emailBox = () => screen.getByLabelText('Email Address');
const sendBtn = () => screen.getByRole('button', { name: /send recovery link|sending/i });

beforeEach(() => {
  vi.clearAllMocks();
  global.fetch = vi.fn();
  render(<MemoryRouter><ForgotPassword /></MemoryRouter>);
});

describe('F08 · forgot-password form', () => {
  // SITUATION: page first loads.
  // CHECKS: heading, an email field that is required + type=email, submit button, and a way back to sign-in.
  it('renders the form with a way back to sign-in', () => {
    expect(screen.getByRole('heading', { name: /admin account recovery/i })).toBeInTheDocument();
    expect(emailBox()).toBeRequired();
    expect(emailBox()).toHaveAttribute('type', 'email');
    expect(sendBtn()).toBeEnabled();
    expect(screen.getByRole('link', { name: /back to sign-in/i })).toHaveAttribute('href', '/admin/login');
  });

  // AC1 SITUATION: admin submits their email (with stray spaces).
  // CHECKS: POST to the recovery endpoint with the trimmed email, then the generic confirmation is shown.
  it('AC1: sends the trimmed email and shows the server confirmation', async () => {
    fetch.mockReturnValueOnce(respond({ message: GENERIC }));
    const user = userEvent.setup();
    await user.type(emailBox(), '  admin@plmb.test ');
    await user.click(sendBtn());

    expect(fetch).toHaveBeenCalledWith('/api/admin/recovery/request', expect.objectContaining({ method: 'POST' }));
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ email: 'admin@plmb.test' });
    expect(await screen.findByRole('status')).toHaveTextContent(GENERIC);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  // AC1/AC3 SITUATION: the UI only ever echoes the server message.
  // CHECKS: nothing in the success view hints that an account does / does not exist.
  it('AC3: the confirmation never says whether the account exists', async () => {
    fetch.mockReturnValueOnce(respond({ message: GENERIC }));
    const user = userEvent.setup();
    await user.type(emailBox(), 'nobody@plmb.test');
    await user.click(sendBtn());
    await screen.findByRole('status');
    expect(document.body.textContent).not.toMatch(/not found|no account|doesn't exist|does not exist|not registered/i);
  });

  // SITUATION: server rejects a malformed email.
  // CHECKS: friendly server message appears in an alert; no confirmation shown.
  it('shows the server validation error in an alert', async () => {
    fetch.mockReturnValueOnce(respond({ error: 'Please enter a valid email address.' }, false));
    const user = userEvent.setup();
    await user.type(emailBox(), 'bad@x.y');
    await user.click(sendBtn());
    expect(await screen.findByRole('alert')).toHaveTextContent('Please enter a valid email address.');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  // SITUATION: rate-limited by the server (429 with its own message).
  it('shows the rate-limit message as a normal alert', async () => {
    fetch.mockReturnValueOnce(respond({ error: 'Too many recovery requests. Please try again later.' }, false));
    const user = userEvent.setup();
    await user.type(emailBox(), 'admin@plmb.test');
    await user.click(sendBtn());
    expect(await screen.findByRole('alert')).toHaveTextContent(/too many recovery requests/i);
  });

  // SITUATION: network is down / server unreachable.
  // CHECKS: friendly text only — no raw "TypeError: Failed to fetch".
  it('shows a friendly message when the server cannot be reached', async () => {
    fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const user = userEvent.setup();
    await user.type(emailBox(), 'admin@plmb.test');
    await user.click(sendBtn());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not reach the server. Please try again.');
    expect(alert.textContent).not.toMatch(/TypeError|Failed to fetch/);
  });

  // SITUATION: request in flight.
  // CHECKS: button is disabled and relabelled so it cannot be double-submitted; re-enabled afterwards.
  it('disables the button while sending and re-enables it after', async () => {
    let resolve;
    fetch.mockReturnValueOnce(new Promise((r) => { resolve = r; }));
    const user = userEvent.setup();
    await user.type(emailBox(), 'admin@plmb.test');
    await user.click(sendBtn());

    expect(screen.getByRole('button', { name: /sending/i })).toBeDisabled();
    resolve({ ok: true, json: async () => ({ message: GENERIC }) });
    expect(await screen.findByRole('button', { name: /send recovery link/i })).toBeEnabled();
  });

  // SITUATION: admin submits twice.
  // CHECKS: an old error is cleared when a new attempt succeeds.
  it('clears a previous error after a successful retry', async () => {
    fetch.mockReturnValueOnce(respond({ error: 'Too many recovery requests. Please try again later.' }, false));
    fetch.mockReturnValueOnce(respond({ message: GENERIC }));
    const user = userEvent.setup();
    await user.type(emailBox(), 'admin@plmb.test');
    await user.click(sendBtn());
    await screen.findByRole('alert');
    await user.click(sendBtn());
    expect(await screen.findByRole('status')).toHaveTextContent(GENERIC);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
