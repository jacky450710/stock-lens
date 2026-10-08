// Local browser QA harness for the exact production component, without a parallel app.
import React from 'react';
import {createRoot} from 'react-dom/client';
import {StockHome} from '@/components/stock/stock-home';
import '../app/globals.css';
import '../app/night.css';
import '../app/product-typography.css';
import './midnight-tokens.css';
import './premium.css';
import './premium-production.css';
createRoot(document.getElementById('root')!).render(<StockHome/>);
