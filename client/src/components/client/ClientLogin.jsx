import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import useRedirectIfSignedIn from '../../util/useRedirectIfSignedIn';
import '../admin/Login.css';

function ClientLogin() {
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [remember, setRemember] = useState(false);
    const [showPw, setShowPw] = useState(false);
    const [error, setError] = useState('');
    const navigate = useNavigate();

    // already signed in? go straight to the dashboard instead of asking again
    const checking = useRedirectIfSignedIn('/api/client/me', '/client');

    async function handleSubmit(e) {
        e.preventDefault();
        setError('');

        try {
            const res = await fetch('/api/client/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, password, remember }),
            });
            const data = await res.json();

            if (!res.ok) {
                setError(data.error || 'Something went wrong, please try again.');
                return;
            }

            if (data.mustChangePassword) {
                navigate('/client/change-password');
            } else {
                navigate('/client');
            }
        } catch {
            setError('Could not reach the server.');
        }
    }

    if (checking) return null;

    return (
        <div className="login-page">
            <div className="main">
                <form className="login_form" onSubmit={handleSubmit}>
                    <div className="login_block">
                        <h2 className="login_header">Client Sign-In</h2>

                        <div className="login_inputs">
                            <div className="username">
                                <input type="email" id="username" placeholder="Email" aria-label="Email" autoComplete="email"
                                    value={email} onChange={e => setEmail(e.target.value)} required />
                            </div>

                            <div className="password" id="pw-container">
                                <input type={showPw ? 'text' : 'password'} id="password" placeholder="Password" aria-label="Password"
                                    autoComplete="current-password"
                                    value={password} onChange={e => setPassword(e.target.value)} required />
                                <button type="button" id="pw-button"
                                    className={showPw ? 'open' : ''}
                                    onClick={() => setShowPw(!showPw)}
                                    aria-label={showPw ? 'Hide password' : 'Show password'} />
                            </div>
                        </div>

                        <div className="remember">
                            <label>
                                <input type="checkbox" checked={remember}
                                    onChange={e => setRemember(e.target.checked)} />
                                Remember Me
                            </label>
                        </div>

                        {error && <p className="login-error" role="alert">{error}</p>}

                        <div className="login_action">
                            <button type="submit" id="login_btn">Log-in</button>
                            <Link to="/client/forgot-password" className="btn">Forgot Password?</Link>
                            <Link to="/" className="btn">Return to Main Page</Link>
                        </div>
                    </div>
                </form>
            </div>
        </div>
    );
}

export default ClientLogin;