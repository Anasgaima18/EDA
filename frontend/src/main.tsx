import React from 'react'
import ReactDOM from 'react-dom/client'
import RouterApp from './RouterApp.tsx'
import './index.css'

const apiBaseUrl = ((import.meta as any).env?.VITE_API_BASE_URL || '').replace(/\/+$/, '');
if (apiBaseUrl) {
  const origFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    if (typeof input === 'string' && input.startsWith('/api/')) {
      return origFetch(`${apiBaseUrl}${input}`, init);
    }
    if (input instanceof Request && input.url.startsWith(`${window.location.origin}/api/`)) {
      const targetUrl = `${apiBaseUrl}${input.url.slice(window.location.origin.length)}`;
      return origFetch(new Request(targetUrl, input), init);
    }
    return origFetch(input, init);
  };
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <RouterApp />
  </React.StrictMode>,
)
