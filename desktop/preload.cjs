const {ipcRenderer}=require('electron');
window.addEventListener('guanlan-ready',event=>{const detail=event.detail;ipcRenderer.send('workspace-ready',{charts:Number(detail?.charts)||0,notes:Number(detail?.notes)||0});},{once:true});
