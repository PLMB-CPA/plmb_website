import { Link } from 'react-router-dom';
import './ReturnLinks.css';

// Link under a page header: back to the public homepage.
// (A "Return to Profile" link used to live here too; it was removed because the
//  admin sidebar and the client dashboard already navigate there.)
function ReturnLinks() {
    return (
        <nav className="return-links" aria-label="Page links">
            <Link to="/" className="return-link">Return to Main Page</Link>
        </nav>
    );
}

export default ReturnLinks;
