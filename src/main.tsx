import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {initNetworkPerfMode} from './lib/networkPerf';

initNetworkPerfMode();
createRoot(document.getElementById('root')!).render(<App />);
