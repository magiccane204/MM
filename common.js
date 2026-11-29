const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const esc=t=>String(t??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let pend=0;const bar=$('#bar');
function prog(on){pend+=on?1:-1;if(!bar)return;if(pend>0){bar.style.opacity=1;bar.style.width='72%';}else{bar.style.width='100%';setTimeout(()=>{if(!pend){bar.style.opacity=0;bar.style.width='0';}},350);}}
function toast(m,err){const t=document.createElement('div');t.className='toast'+(err?' err':'');t.textContent=m;$('#toasts').append(t);setTimeout(()=>t.remove(),4200);}
async function busy(btn,fn){btn.classList.add('loading');try{return await fn();}finally{btn.classList.remove('loading');}}
const hideSplash=(t0)=>setTimeout(()=>$('#splash')?.classList.add('done'),Math.max(0,700-(Date.now()-t0)));
