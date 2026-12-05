import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ClientForgotPassword from './ClientForgotPassword';

beforeEach(() => {
    render(<MemoryRouter><ClientForgotPassword /></MemoryRouter>);
});

describe('client password recovery request', () => {
    it('sends the email to the recovery endpoint and shows the generic response', async () => {
        global.fetch = vi.fn().mockResolvedValueOnce({
            ok: true,
            json: async () => ({
                message: 'If a client account is registered with that email, a recovery link will be sent.',
            }),
        });
        const user = userEvent.setup();
        const email = screen.getByLabelText('Email Address');
        await user.type(email, 'client.demo@example.com');
        await user.click(screen.getByRole('button', { name: 'Send Recovery Link' }));

        expect(fetch).toHaveBeenCalledWith('/api/client/recovery/request', expect.objectContaining({
            method: 'POST',
            body: JSON.stringify({ email: 'client.demo@example.com' }),
        }));
        expect(await screen.findByRole('status')).toHaveTextContent(
            'If a client account is registered with that email, a recovery link will be sent.'
        );
    });
});
