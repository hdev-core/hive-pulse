import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { IS_TOOLBAR_POPUP } from './utils/surface';

// Before the first render, so the side panel never paints at the popup's 380x600 first.
if (!IS_TOOLBAR_POPUP) document.documentElement.classList.add('surface-panel');

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);