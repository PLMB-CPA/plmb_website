import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

/**
 * Skip the sign-in form when a session is already live.
 *
 * Asks the server who you are; if it answers, you get sent straight to `to`.
 * Returns `checking` so the caller can hold the form back until the answer is
 * in, otherwise the form flashes up for a moment before the redirect lands.
 *
 * To sign in as somebody else, log out first.
 */
function useRedirectIfSignedIn(meUrl, to) {
    const [checking, setChecking] = useState(true);
    const navigate = useNavigate();

    useEffect(() => {
        let cancelled = false;

        let pending;
        try {
            pending = fetch(meUrl);
        } catch {
            // no fetch available (some test environments): fall back to the form
            setChecking(false);
            return undefined;
        }

        pending
            .then(res => {
                if (cancelled) return;
                if (res.ok) navigate(to, { replace: true });
                else setChecking(false);
            })
            // no reachable server means no usable session: show the form
            .catch(() => { if (!cancelled) setChecking(false); });

        return () => { cancelled = true; };
    }, [meUrl, to, navigate]);

    return checking;
}

export default useRedirectIfSignedIn;
