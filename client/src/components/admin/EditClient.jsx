import { useState, useEffect } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import AdminHeader from './AdminHeader';
import './AdminCreation.css';

// Fields the backend's updateClient accepts. Email is intentionally not editable.
const EDITABLE = ['firstName', 'lastName', 'phoneNumber', 'businessName', 'address', 'city', 'tin', 'birthday'];

function toForm(client) {
    return {
        firstName: client.firstName || '',
        lastName: client.lastName || '',
        phoneNumber: client.phoneNumber || '',
        businessName: client.businessName || '',
        address: client.address || '',
        city: client.city || '',
        tin: client.tin || '',
        // <input type="date"> needs YYYY-MM-DD
        birthday: client.birthday ? String(client.birthday).slice(0, 10) : '',
    };
}

function EditClient() {
    const { id } = useParams();
    const navigate = useNavigate();
    const [client, setClient] = useState(null);
    const [form, setForm] = useState(null);
    const [loadError, setLoadError] = useState('');
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');
    const [submitting, setSubmitting] = useState(false);

    // There is no GET /api/admin/clients/:id route, so load the list and pick this client.
    useEffect(() => {
        fetch('/api/admin/clients')
            .then(res => res.json())
            .then(data => {
                if (!Array.isArray(data)) {
                    setLoadError(data.error || 'Failed to load client.');
                    return;
                }
                const found = data.find(c => c._id === id);
                if (!found) {
                    setLoadError('Client not found.');
                    return;
                }
                setClient(found);
                setForm(toForm(found));
            })
            .catch(() => setLoadError('Failed to load client.'));
    }, [id]);

    function handleChange(e) {
        setForm({ ...form, [e.target.name]: e.target.value });
    }

    async function handleSubmit(e) {
        e.preventDefault();
        setError('');
        setSuccess('');

        const body = Object.fromEntries(EDITABLE.map(k => [k, form[k]]));
        const required = ['firstName', 'lastName', 'phoneNumber', 'businessName', 'address', 'city'];
        if (required.some(k => !body[k].trim())) {
            setError('Please fill in all required fields.');
            return;
        }

        setSubmitting(true);
        try {
            const res = await fetch(`/api/admin/clients/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || data.error) {
                setError(data.error || 'Could not update client.');
                return;
            }
            setClient(data.client);
            setForm(toForm(data.client));
            setSuccess('Client updated.');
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
                    <Link to="/admin/clients" className="btn-secondary">Back to Manage Clients</Link>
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
                        <Link to="/admin/clients">Manage Clients</Link>
                        <span className="sep" aria-hidden="true">/</span>
                        <span>Edit Client</span>
                    </nav>
                    <h1>Edit Client</h1>
                    <p>Update the details on file for {client.firstName} {client.lastName}.</p>
                </div>

                <form className="form-card" onSubmit={handleSubmit}>
                    <section className="form-section">
                        <div>
                            <h2>Contact person</h2>
                            <p className="section-hint">Who logs in to the portal.</p>
                        </div>
                        <div className="form-grid">
                            <label className="field">
                                First name
                                <input name="firstName" value={form.firstName} onChange={handleChange} required />
                            </label>
                            <label className="field">
                                Last name
                                <input name="lastName" value={form.lastName} onChange={handleChange} required />
                            </label>
                            <label className="field">
                                Email
                                <input name="email" type="email" value={client.email} readOnly disabled />
                                <span className="field-hint">The email is the client’s login and can’t be changed here.</span>
                            </label>
                            <label className="field">
                                Phone number
                                <input name="phoneNumber" type="tel" value={form.phoneNumber} onChange={handleChange} required />
                            </label>
                            <label className="field">
                                Birthday
                                <input name="birthday" type="date" value={form.birthday} onChange={handleChange} />
                            </label>
                        </div>
                    </section>

                    <section className="form-section">
                        <div>
                            <h2>Business</h2>
                            <p className="section-hint">The company the firm handles for this client.</p>
                        </div>
                        <div className="form-grid">
                            <label className="field full">
                                Business name
                                <input name="businessName" value={form.businessName} onChange={handleChange} required />
                            </label>
                            <label className="field full">
                                Address
                                <input name="address" value={form.address} onChange={handleChange} required />
                            </label>
                            <label className="field">
                                City
                                <input name="city" value={form.city} onChange={handleChange} required />
                            </label>
                            <label className="field">
                                TIN
                                <input name="tin" placeholder="123-456-789-000" value={form.tin} onChange={handleChange} />
                                <span className="field-hint">9 digits, plus an optional 3-digit branch code.</span>
                            </label>
                        </div>
                    </section>

                    {error && <p className="form-message error">{error}</p>}
                    {success && <p className="form-message success">{success}</p>}

                    <div className="form-actions">
                        <button type="button" className="btn-secondary" onClick={() => navigate('/admin/clients')}>
                            Back to clients
                        </button>
                        <button type="submit" className="btn-primary" disabled={submitting}>
                            {submitting ? 'Saving...' : 'Save changes'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}

export default EditClient;