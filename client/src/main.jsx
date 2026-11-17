import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './index.css';

// StrictMode is intentionally not used: its double-mounting would start/stop the camera scanner twice in development.
createRoot(document.getElementById('root')).render(<App />);
