import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

/**
 * Skip the sign-in form when a session is already live.
 *
 * Asks the server who you are; if it answers OK, you get sent straight to `to`.
 * Returns `checking` so the caller can hold the form back until the answer is
 * in, otherwise the form flashes up for a moment before the redirect lands.
 *
 * Anything other than a clean OK -- a 401/403, a network failure, or a test
 * stub that hands back something that isn't a response -- counts as "not
 * signed in" and shows the form.
 *
 * To sign in as somebody else, log out first.
 */
function useRedirectIfSignedIn(meUrl, to) {
    const [checking, setChecking] = useState(true);
    const navigate = useNavigate();

    useEffect(() => {
        let cancelled = false;
        const showForm = () => { if (!cancelled) setChecking(false); };

        let pending;
        try {
            // Promise.resolve() so a stub returning a non-promise can't throw here
            pending = Promise.resolve(fetch(meUrl));
        } catch {
            showForm();
            return undefined;
        }

        pending
            .then(res => {
                if (cancelled) return;
                if (res && res.ok) navigate(to, { replace: true });
                else setChecking(false);
            })
            .catch(showForm);

        return () => { cancelled = true; };
    }, [meUrl, to, navigate]);

    return checking;
}

export default useRedirectIfSignedIn;
