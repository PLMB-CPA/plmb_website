import { useState, useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import AdminHeader from './AdminHeader';
import './AdminCreation.css';

// Fields the backend's updateAdmin accepts (same rules as the admin's own profile).
const EDITABLE = ['username', 'name', 'email'];

function toForm(admin) {
    return {
        username: admin.username || '',
        name: admin.name || '',
        email: admin.email || '',
    };
}

function EditAdmin() {
    const { id } = useParams();
    const [admin, setAdmin] = useState(null);
    const [form, setForm] = useState(null);
    const [loadError, setLoadError] = useState('');
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');
    const [submitting, setSubmitting] = useState(false);

    // There is no GET /api/admin/users/:id route, so load the list and pick this admin.
    useEffect(() => {
        fetch('/api/admin/users')
            .then(res => res.json())
            .then(data => {
                if (!Array.isArray(data)) {
                    setLoadError(data.error || 'Failed to load admin.');
                    return;
                }
                const found = data.find(a => a._id === id);
                if (!found) {
                    setLoadError('Admin not found.');
                    return;
                }
                setAdmin(found);
                setForm(toForm(found));
            })
            .catch(() => setLoadError('Failed to load admin.'));
    }, [id]);

    function handleChange(e) {
        setForm({ ...form, [e.target.name]: e.target.value });
    }

    async function handleSubmit(e) {
        e.preventDefault();
        setError('');
        setSuccess('');

        const body = Object.fromEntries(EDITABLE.map(k => [k, form[k]]));
        if (!body.username.trim()) {
            setError('Username is required.');
            return;
        }

        setSubmitting(true);
        try {
            const res = await fetch(`/api/admin/users/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || data.error) {
                setError(data.error || 'Could not update admin.');
                return;
            }
            setAdmin(data.admin);
            setForm(toForm(data.admin));
            setSuccess('Admin updated.');
        } catch {
            setError('Network error. Try again.');
        } finally {
            setSubmitting(false);
        }
    }

    if (loadError) {
        return (
            <div className="admin-form-page">
                <AdminHeader />
                <div className="form-wrap">
                    <p className="form-message error">{loadError}</p>
                    <Link to="/admin/manage" className="btn-secondary">Back to Manage Admin</Link>
                </div>
            </div>
        );
    }
    if (!form) return <p>Loading…</p>;

    return (
        <div className="admin-form-page">
            <AdminHeader />

            <div className="form-wrap">
                <div className="form-title">
                    <nav className="breadcrumb" aria-label="Breadcrumb">
                        <Link to="/admin/manage">Manage Admin</Link>
                        <span className="sep" aria-hidden="true">/</span>
                        <span>Edit Admin</span>
                    </nav>
                    <h1>Edit Admin</h1>
                    <p>Update the details on file for {admin.name || admin.username}.</p>
                </div>

                <form className="form-card" onSubmit={handleSubmit}>
                    <section className="form-section">
                        <div>
                            <h2>Account</h2>
                            <p className="section-hint">The username is used to sign in to the admin portal.</p>
                        </div>
                        <div className="form-grid">
                            <label className="field">
                                Username
                                <input name="username" value={form.username} onChange={handleChange} required minLength={8} maxLength={24} />
                                <span className="field-hint">8 to 24 characters.</span>
                            </label>
                            <label className="field">
                                Name
                                <input name="name" value={form.name} onChange={handleChange} maxLength={60} />
                            </label>
                            <label className="field full">
                                Email
                                <input name="email" type="email" value={form.email} onChange={handleChange} />
                            </label>
                        </div>
                    </section>

                    {error && <p className="form-message error">{error}</p>}
                    {success && <p className="form-message success">{success}</p>}

                    <div className="form-actions">
                        <Link to="/admin/manage" className="btn-secondary">Back to admins</Link>
                        <button type="submit" className="btn-primary" disabled={submitting}>
                            {submitting ? 'Saving...' : 'Save changes'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}

export default EditAdmin;
