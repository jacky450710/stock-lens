import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import '../app/globals.css';
import '../app/night.css';
import '../app/product-typography.css';
import './premium.css';
import {PremiumStockPreview} from './premium-stock-preview';
createRoot(document.getElementById('root')!).render(<StrictMode><PremiumStockPreview/></StrictMode>);
