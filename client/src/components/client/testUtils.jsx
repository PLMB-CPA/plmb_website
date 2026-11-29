import { vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

export const reply = (body, status = 200) => ({
    status, ok: status >= 200 && status < 300, json: () => Promise.resolve(body),
});

// routes: { '/api/path': reply(...) or an Error to simulate a network failure }
export function mockFetch(routes) {
    const fn = vi.fn((url) => {
        const r = routes[url];
        if (!r) return Promise.reject(new Error(`unmocked ${url}`));
        return r instanceof Error ? Promise.reject(r) : Promise.resolve(r);
    });
    vi.stubGlobal('fetch', fn);
    return fn;
}

export function renderAt(path, element) {
    return render(
        <MemoryRouter initialEntries={[path]}>
            <Routes>
                <Route path={path} element={element} />
                <Route path="/client/login" element={<p>login page</p>} />
                <Route path="/client/change-password" element={<p>change password page</p>} />
            </Routes>
        </MemoryRouter>
    );
}

export const ME = { firstName: 'Ana', lastName: 'Cruz', email: 'ana@example.com' };

export const daysFromNow = (n) => {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + n);
    return d.toISOString();
};
