(function(){
 const button=document.getElementById('portal-theme')
 let value='dark'
 try{const saved=localStorage.getItem('darkMode');value=saved===null?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):saved==='true'?'dark':'light'}catch{}
 function apply(){document.documentElement.dataset.theme=value;if(button){button.textContent=value==='dark'?'Modo claro':'Modo oscuro';button.setAttribute('aria-pressed',String(value==='dark'))}}
 apply()
 button?.addEventListener('click',()=>{value=value==='dark'?'light':'dark';try{localStorage.setItem('darkMode',String(value==='dark'))}catch{}apply()})
})()
