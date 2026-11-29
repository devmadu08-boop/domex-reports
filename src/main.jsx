import {installDesktopStorage} from './services/desktopStorage.js';
import "./index.css";
try {
  if(window.domexDesktop){installDesktopStorage(window.domexDesktop);document.documentElement.classList.add('desktop-app');}
  import('./renderApp.jsx').catch(showStartupError);
}catch(error){showStartupError(error);}
function showStartupError(error){document.getElementById('root').textContent='DOMEX could not open its local workspace: '+error.message;window.domexDesktop?.startupError(error.message).catch(()=>{});}
