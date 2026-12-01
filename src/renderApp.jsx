import "./utils/exportFile.css";
import React from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.jsx';
import DesktopChrome from './components/DesktopChrome.jsx';
import DesktopAuthRelay from './components/DesktopAuthRelay.jsx';
const relay=!window.domexDesktop&&location.pathname==='/desktop-auth/';
const interaction=window.domexDesktop&&location.pathname==='/desktop-interaction/';
createRoot(document.getElementById('root')).render(<React.StrictMode><DesktopChrome/>{relay?<DesktopAuthRelay/>:interaction?<section style={{padding:40}}><h1>DOMEX interaction check</h1><label>Test text<input aria-label="Test text" id="desktop-test-text"/></label><button onClick={()=>document.getElementById('desktop-test-result').textContent='Clicked: '+document.getElementById('desktop-test-text').value}>Test click</button><p id="desktop-test-result">Waiting for click</p></section>:<App/>}</React.StrictMode>);
