import { createRoot } from 'react-dom/client';
import '@fontsource-variable/fraunces/full.css';
import '@fontsource-variable/fraunces/full-italic.css';
import '@fontsource-variable/manrope';
import './styles/app.css';
import './styles/plus.css';
import { App } from './App';

createRoot(document.getElementById('root')!).render(<App />);
