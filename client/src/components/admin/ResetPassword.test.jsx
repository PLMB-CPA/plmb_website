import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import ResetPassword from './ResetPassword.jsx';

const TOKEN = 'a1b2c3d4'.repeat(8); // 64 hex chars
const INVALID_MSG = 'This recovery link is invalid or has expired. Please request a new link.';
const respond = (data, ok = true) => Promise.resolve({ ok, json: async () => data });

// ResetPassword reads the token from window.location.search on first render.
function visit(search) {
  window.history.pushState({}, '', `/admin/reset-password${search}`);
  return render(<MemoryRouter><ResetPassword /></MemoryRouter>);
}
const newPw = () => screen.getByLabelText('New Password');
const confirmPw = () => screen.getByLabelText('Confirm New Password');
const resetBtn = () => screen.getByRole('button', { name: /reset password|resetting/i });

beforeEach(() => {
  vi.clearAllMocks();
  global.fetch = vi.fn();
});

describe('F08 AC2 · bad links never show the form', () => {
  // SITUATION: link has no token / a malformed token (typo'd, truncated, tampered).
  // CHECKS: invalid message + a "Request a New Recovery Link" option that goes to /admin/forgot-password.
  it.each([
    ['no token', ''],
    ['a too-short token', '?token=abc123'],
    ['a non-hex token', `?token=${'z'.repeat(64)}`],
  ])('shows the invalid-link state for %s', (_label, search) => {
    visit(search);
    expect(screen.getByRole('alert')).toHaveTextContent('This recovery link is invalid.');
    expect(screen.getByRole('link', { name: /request a new recovery link/i }))
      .toHaveAttribute('href', '/admin/forgot-password');
    expect(screen.queryByLabelText('New Password')).not.toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('F08 · reset form with a well-formed token', () => {
  // SITUATION: admin opens the emailed link.
  // CHECKS: form is shown, password rules are displayed, and the token is scrubbed from the address bar.
  it('shows the form and removes the token from the URL', () => {
    visit(`?token=${TOKEN}`);
    expect(newPw()).toBeRequired();
    expect(confirmPw()).toBeRequired();
    expect(screen.getByText(/at least 10\s+characters/i)).toBeInTheDocument();
    expect(window.location.search).toBe('');
  });

  // SITUATION: the two password fields differ.
  // CHECKS: client-side error, and NO request is sent.
  it('blocks mismatched passwords without calling the server', async () => {
    visit(`?token=${TOKEN}`);
    const user = userEvent.setup();
    await user.type(newPw(), 'BrandNew#2027');
    await user.type(confirmPw(), 'Different#2027');
    await user.click(resetBtn());
    expect(await screen.findByRole('alert')).toHaveTextContent('Passwords do not match.');
    expect(fetch).not.toHaveBeenCalled();
  });

  // SITUATION: valid submit.
  // CHECKS: POST body has {token, newPassword}; success message replaces the form; link back to sign-in.
  it('submits token + new password and shows success with a link to sign-in', async () => {
    fetch.mockReturnValueOnce(respond({ message: 'Password reset successfully. You can now log in.' }));
    visit(`?token=${TOKEN}`);
    const user = userEvent.setup();
    await user.type(newPw(), 'BrandNew#2027');
    await user.type(confirmPw(), 'BrandNew#2027');
    await user.click(resetBtn());

    expect(fetch).toHaveBeenCalledWith('/api/admin/recovery/reset', expect.objectContaining({ method: 'POST' }));
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ token: TOKEN, newPassword: 'BrandNew#2027' });
    expect(await screen.findByRole('status')).toHaveTextContent('Password reset successfully');
    expect(screen.getByRole('link', { name: /return to sign-in/i })).toHaveAttribute('href', '/admin/login');
    expect(screen.queryByLabelText('New Password')).not.toBeInTheDocument();
  });

  // AC2 SITUATION: token looks fine but the server says it is expired / used.
  // CHECKS: view switches to the invalid state with the server message and the request-a-new-link option.
  it('AC2: switches to the invalid state when the server rejects the token', async () => {
    fetch.mockReturnValueOnce(respond({ code: 'INVALID_RECOVERY_TOKEN', error: INVALID_MSG }, false));
    visit(`?token=${TOKEN}`);
    const user = userEvent.setup();
    await user.type(newPw(), 'BrandNew#2027');
    await user.type(confirmPw(), 'BrandNew#2027');
    await user.click(resetBtn());

    expect(await screen.findByRole('alert')).toHaveTextContent(INVALID_MSG);
    expect(screen.getByRole('link', { name: /request a new recovery link/i }))
      .toHaveAttribute('href', '/admin/forgot-password');
    expect(screen.queryByLabelText('New Password')).not.toBeInTheDocument();
  });

  // SITUATION: weak password (token still valid).
  // CHECKS: error shown, form STAYS so the admin can fix it (not treated as an invalid link).
  it('keeps the form open after a weak-password error', async () => {
    fetch.mockReturnValueOnce(respond({ error: 'Password must be at least 10 characters long' }, false));
    visit(`?token=${TOKEN}`);
    const user = userEvent.setup();
    await user.type(newPw(), 'Ab#1');
    await user.type(confirmPw(), 'Ab#1');
    await user.click(resetBtn());

    expect(await screen.findByRole('alert')).toHaveTextContent(/at least 10 characters/i);
    expect(newPw()).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /request a new recovery link/i })).not.toBeInTheDocument();
  });

  // SITUATION: network failure.
  // CHECKS: friendly text only; form stays.
  it('shows a friendly message when the server cannot be reached', async () => {
    fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    visit(`?token=${TOKEN}`);
    const user = userEvent.setup();
    await user.type(newPw(), 'BrandNew#2027');
    await user.type(confirmPw(), 'BrandNew#2027');
    await user.click(resetBtn());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not reach the server. Please try again.');
    expect(alert.textContent).not.toMatch(/TypeError|Failed to fetch/);
    expect(newPw()).toBeInTheDocument();
  });

  // SITUATION: request in flight.
  // CHECKS: button disabled + relabelled (no double-submit).
  it('disables the button while resetting', async () => {
    fetch.mockReturnValueOnce(new Promise(() => {}));
    visit(`?token=${TOKEN}`);
    const user = userEvent.setup();
    await user.type(newPw(), 'BrandNew#2027');
    await user.type(confirmPw(), 'BrandNew#2027');
    await user.click(resetBtn());
    expect(screen.getByRole('button', { name: /resetting/i })).toBeDisabled();
  });
});
