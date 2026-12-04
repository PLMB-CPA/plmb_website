import { Outlet, NavLink, Link } from 'react-router-dom';
import './PublicLayout.css';

function PublicLayout() {
    return (
        <div className="public-layout">
            <div className="header">
                <img id="logo" src="/image/logo.png" alt="Logo" />
                <h1>Po Lao Marquez Benedictos & Co.</h1>
                <p>Certified Public Accountants</p>
                {/* grid mirrors the nav below, so the button lands in the same
                    column as the last nav item (Contact Us) */}
                <div className="header-login-row">
                    <Link to="/client/login" className="header-login">
                        Client Login
                    </Link>
                </div>
            </div>

            <nav>
                <NavLink to="/" end>Home</NavLink>
                <NavLink to="/services">Services</NavLink>
                <NavLink to="/about">About Us</NavLink>
                <NavLink to="/newsletter">Newsletter</NavLink>
                <NavLink to="/contact">Contact Us</NavLink>
            </nav>

            <main className="public-main">
                <Outlet />
            </main>

            <footer className="footer">
                <p>
                    <Link to="/admin/login">© Po Lao Marquez Benedictos & Co.</Link> | All Rights Reserved
                </p>
            </footer>
        </div>
    );
}

export default PublicLayout;
