import { Link } from 'react-router-dom';
import './ReturnLinks.css';

// Links under a page header: back to the public homepage, and back to the profile page
function ReturnLinks({ profileTo, showProfile = true }) {
    return (
        <nav className="return-links" aria-label="Page links">
            <Link to="/" className="return-link">Return to Main Page</Link>
            {showProfile && profileTo && (
                <Link to={profileTo} className="return-link">Return to Profile</Link>
            )}
        </nav>
    );
}

export default ReturnLinks;
